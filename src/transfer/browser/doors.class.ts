import { describeDoor, doorOf, DOORS, readDoors, writeDoors } from '../protocol/doors.function';

import { ConnectionBlockedError } from './errors';
import { IPeer, isOver, once, openPeer } from './open-peer.function';

/** The service calls for 6 seconds, and what is found takes a moment to open */
const FINDING_TIMEOUT = 10_000;
/** Without doors nearly nothing opens in these networks. Only what is in the same house, or through IPv6 */
const ALONE_TIMEOUT = 4000;
const CHANNEL_TIMEOUT = 5000;

export interface ILane extends IPeer {
    /** Whoever leaves last closes it */
    leave(): void;
}

interface IShared extends IPeer {
    lanes: number;
    /** The channel that it was opened with is of the first one that comes */
    taken: boolean;
}

/**
 * For the networks that do not say where to call them (`doors.function`). To find a way in costs hundreds of calls, so
 * it is done once and everybody goes through it, each one with its own channel. One of these for each service
 */
export class Doors {
    private shared?: Promise<IShared>;

    /** Through the way that there is, or that somebody is looking for. Nothing when there is none */
    public async join(): Promise<ILane | undefined> {
        return this.shared && this.enter(this.shared);
    }

    /** `first` is the usual connection. If somebody else is already looking for a way, it is not needed */
    public open(first: IPeer, connect: (sdp: string) => Promise<string>): Promise<ILane> {
        if (this.shared) {
            first.peer.close();
        } else {
            this.shared = this.find(first, connect).then((found) => ({ ...found, lanes: 0, taken: false }));
        }

        return this.enter(this.shared);
    }

    private async enter(shared: Promise<IShared>): Promise<ILane> {
        const forget = () => {
            if (this.shared === shared) {
                this.shared = undefined;
            }
        };
        const found = await shared.catch((error) => {
            forget();
            throw error;
        });
        const { peer } = found;
        const channel = found.taken ? peer.createDataChannel('parts') : found.channel;
        const watch = () => isOver(peer) && forget();
        const leave = () => {
            peer.removeEventListener('connectionstatechange', watch);
            channel.close();

            if (!--found.lanes) {
                forget();
                peer.close();
            }
        };

        found.taken = true;
        found.lanes++;
        peer.addEventListener('connectionstatechange', watch);

        if (!(await once(channel, 'open', CHANNEL_TIMEOUT, () => channel.readyState === 'open'))) {
            forget();
            leave();
            throw new ConnectionBlockedError();
        }

        return { peer, channel, leave };
    }

    /** Calls from many places at once. The usual one can also open, by itself */
    private async find(first: IPeer, connect: (sdp: string) => Promise<string>): Promise<IPeer> {
        const others = await Promise.all(Array.from({ length: DOORS }, () => openPeer([]).catch(() => undefined)));
        const doors = others.filter((one) => one !== undefined && !!doorOf(one.peer.localDescription!.sdp)) as IPeer[];
        const all = [first, ...doors];
        let winner: IPeer | undefined;

        try {
            const answer = readDoors(
                await connect(
                    writeDoors(
                        first.peer.localDescription!.sdp,
                        doors.map(({ peer }) => doorOf(peer.localDescription!.sdp)!),
                    ),
                ),
            );
            // A service that does not know of them may give ours back, but it never says where it waits
            const theirs = answer.at ? answer.doors : [];
            const patience = theirs.length ? FINDING_TIMEOUT : ALONE_TIMEOUT;
            const opening = Promise.any(
                all.map(async (one) => {
                    if (!(await once(one.channel, 'open', patience, () => one.channel.readyState === 'open'))) {
                        throw new ConnectionBlockedError();
                    }

                    return one;
                }),
            ).catch(() => undefined);

            await Promise.all([
                first.peer.setRemoteDescription({ type: 'answer', sdp: answer.sdp }),
                ...theirs.map((door, index) =>
                    doors[index]?.peer
                        .setRemoteDescription({ type: 'answer', sdp: describeDoor(answer.sdp, door, answer.at) })
                        // One less
                        .catch(() => {}),
                ),
            ]);
            winner = await opening;

            if (!winner) {
                throw new ConnectionBlockedError();
            }

            return winner;
        } finally {
            [...all, ...others].forEach((one) => one && one !== winner && one.peer.close());
        }
    }
}
