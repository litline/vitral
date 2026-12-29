import { BlockList, isIPv4 } from 'node:net';

import { IAddress, IDoor, describeDoor, doorOf } from '../protocol/doors.function';
import { IOffer, isGuest } from '../protocol/link.type';
import { natOf } from '../protocol/nat-of.function';

import { freePort, Front, IKnockOptions } from './front.class';

/** Most of them open in less than 2 seconds */
const PATIENCE = 12_000;
/** After one has opened, for the browser to choose it. The others are not needed */
const CHOOSING = 5000;
/** What a search can take, and the least that is worth it: half of them find something with it */
const FULL_SEARCH = 3000;
const SHORT_SEARCH = 1000;
/**
 * A router remembers for a while each call that nobody answered, and the one of a house does not have memory for much
 * more. These are the most at once, and how many it forgets each second
 */
const MEMORY = 4500;
const FORGOTTEN = 150;

/** Where nobody has to be called: this machine, this house, and what is not of anybody */
const NOBODY = new BlockList();

(
    [
        ['0.0.0.0', 8],
        ['10.0.0.0', 8],
        ['100.64.0.0', 10],
        ['127.0.0.0', 8],
        ['169.254.0.0', 16],
        ['172.16.0.0', 12],
        ['192.0.0.0', 24],
        ['192.168.0.0', 16],
        ['198.18.0.0', 15],
        ['224.0.0.0', 3],
    ] as const
).forEach(([network, prefix]) => NOBODY.addSubnet(network, prefix));

/** One of the connections behind a front */
export interface IBehind {
    sdp: string;
    /** Only this port, only inside of this machine */
    port: number;
    onOpen(): void;
    /** Also when it never opened */
    onClose(): void;
}

export interface IBehindPeer {
    /** Nothing when it could not be */
    sdp?: string;
    close(): void;
}

export interface IDoorsResult {
    user: string;
    opened: boolean;
    knocks: number;
    milliseconds: number;
}

export interface IDoorKeeperOptions {
    accept(connection: IBehind, user: string): Promise<IBehindPeer>;
    /** To know how it goes in real networks. Never with the address */
    onResult(result: IDoorsResult): void;
    knocking?: Partial<IKnockOptions>;
    openFront?: typeof Front.open;
}

/** For the browsers whose network does not say where to call them (`doors.function`). One at a time */
export class DoorKeeper {
    private port?: Promise<number>;
    private busy = false;
    /** Calls that the router remembered the last time, and when it was */
    private remembered = 0;
    private since = 0;

    constructor(private readonly options: IDoorKeeperOptions) {}

    /** What to add to the answer. Nothing when it can not be now: then, it goes on as always */
    public async open(
        { user, sdp, stunUrls }: IOffer,
        doors: IDoor[],
    ): Promise<{ doors: IDoor[]; at: IAddress } | undefined> {
        const { nat, address } = natOf(sdp);

        // The address is what the browser says, and nobody can check it. That is why there are so few calls, never to
        // a private network, and only for somebody with an account
        if (this.busy || this.room < SHORT_SEARCH || isGuest(user) || nat !== 'variable' || !isSomebody(address)) {
            return undefined;
        }

        this.busy = true;
        const front = await (this.options.openFront ?? Front.open)(stunUrls).catch(() => undefined);

        if (!front) {
            this.busy = false;

            return undefined;
        }

        const start = Date.now();
        const peers: IBehindPeer[] = [];
        const opened = new Set<number>();
        let ended = false;
        let found = false;
        const finish = () => {
            if (!ended) {
                ended = true;
                clearTimeout(timer);
                this.remembered = MEMORY - this.room + front.knocks;
                this.since = Date.now();
                this.busy = false;
                this.options.onResult({
                    user,
                    opened: found,
                    knocks: front.knocks,
                    milliseconds: Date.now() - start,
                });
            }
        };
        /** The ones that have opened go on, with the front that takes them out */
        const leave = () => {
            finish();
            peers.forEach((peer, index) => !opened.has(index) && peer.close());

            if (!opened.size) {
                front.close();
            }
        };
        const timer = setTimeout(leave, PATIENCE);

        try {
            const port = await (this.port ??= freePort());

            peers.push(
                ...(await Promise.all(
                    doors.map((door, index) =>
                        this.options.accept(
                            {
                                port,
                                sdp: describeDoor(sdp, door),
                                onOpen: () => {
                                    found = true;
                                    opened.add(index);
                                    finish();
                                    setTimeout(leave, CHOOSING);
                                },
                                onClose: () => {
                                    if (opened.delete(index) && !opened.size) {
                                        leave();
                                    }
                                },
                            },
                            user,
                        ),
                    ),
                )),
            );
            const ours = peers.map((peer) => peer.sdp && doorOf(peer.sdp));

            // They go by their place: without one of them, the others would not be of whom they seem
            if (!ours.every((door) => !!door)) {
                leave();

                return undefined;
            }

            front.serve(
                ours.map(({ ufrag }) => ufrag),
                port,
            );
            front.knock(address!, { knocks: Math.min(FULL_SEARCH, this.room), ...this.options.knocking });

            return { doors: ours, at: front.at };
        } catch {
            this.port = undefined;
            leave();

            return undefined;
        }
    }

    /** Calls that still fit in the memory of the router */
    private get room() {
        return MEMORY - Math.max(0, this.remembered - ((Date.now() - this.since) * FORGOTTEN) / 1000);
    }
}

function isSomebody(address = '') {
    return isIPv4(address) && !NOBODY.check(address);
}
