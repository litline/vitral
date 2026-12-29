import { createSocket, Socket } from 'node:dgram';
import { lookup } from 'node:dns/promises';

import { DOORS, IAddress } from '../protocol/doors.function';

import { askAddress, calledBy, readAddress } from './stun.function';

const HOME = '127.0.0.1';
const KNOCKS_PER_SECOND = 500;
const TICK = 20;
/** The ones before are for the system: nobody goes out through them */
const FIRST_PORT = 1024;
const PORTS = 65_536 - FIRST_PORT;

/** A browser with all its doors, and some that have changed of place */
const MAX_CALLERS = 2 * DOORS;

const STUN_TIMEOUT = 1500;
const STUN_AGAIN = 400;

export interface IKnockOptions {
    /** The most */
    knocks: number;
    /** Each second */
    pace?: number;
    port?: () => number;
}

const keyOf = ({ address, port }: IAddress) => `${address}:${port}`;

const bind = (address?: string) =>
    new Promise<Socket>((resolve, reject) => {
        const socket = createSocket('udp4');

        socket.once('error', reject);
        socket.bind(0, address, () => {
            socket.off('error', reject);
            // What can not be sent is lost, as anything else in UDP
            socket.on('error', () => {});
            resolve(socket);
        });
    });

/** A port of this machine that nobody uses */
export async function freePort(): Promise<number> {
    const socket = await bind(HOME);
    const { port } = socket.address();

    await new Promise<void>((resolve) => socket.close(() => resolve()));

    return port;
}

/**
 * One address for many connections. It calls ports at random until it finds a door of the browser (`doors.function`), and
 * passes what comes through it to the connection that it asks for, which only listens inside this machine
 */
export class Front {
    /** How each one that has called is seen from inside */
    private readonly callers = new Map<string, Promise<Socket | undefined>>();
    private readonly names = new Set<string>();
    private inside = 0;
    private closed = false;
    private knocking?: ReturnType<typeof setInterval>;

    /** How many ports it has called */
    public knocks = 0;

    private constructor(
        private readonly socket: Socket,
        public readonly at: IAddress,
    ) {
        socket.on('message', (message, { address, port }) => void this.pass(message, { address, port }));
    }

    /** Nothing when this network is not `steady`: nobody would find us either */
    public static async open(stunUrls: string[]): Promise<Front | undefined> {
        const socket = await bind();
        const seen = (await Promise.all(stunUrls.map((url) => Front.ask(socket, url)))).filter((one) => one !== undefined);

        if (!seen.length || new Set(seen.map(keyOf)).size > 1) {
            socket.close();

            return undefined;
        }

        return new Front(socket, { address: seen[0].address, port: seen[0].port });
    }

    /** How a STUN server sees this socket */
    private static async ask(socket: Socket, url: string): Promise<IAddress | undefined> {
        const [, host, port = '3478'] = /^stun:([^:?]+)(?::(\d+))?/.exec(url) ?? [];
        const server = host && (await lookup(host, { family: 4 }).catch(() => undefined));

        if (!server) {
            return undefined;
        }

        const { id, message } = askAddress();
        const send = () => socket.send(message, Number(port), server.address, () => {});

        return new Promise((resolve) => {
            const finish = (found?: IAddress) => {
                clearInterval(again);
                clearTimeout(timer);
                socket.off('message', read);
                resolve(found);
            };
            const read = (answer: Buffer) => {
                const found = readAddress(answer);

                if (found?.id === id) {
                    finish(found);
                }
            };
            const again = setInterval(send, STUN_AGAIN);
            const timer = setTimeout(finish, STUN_TIMEOUT);

            socket.on('message', read);
            send();
        });
    }

    /** `names` are the `ufrag` of the connections, all of them behind the same port */
    public serve(names: string[], port: number) {
        names.forEach((name) => this.names.add(name));
        this.inside = port;
    }

    /** Until somebody calls, or there have been too many */
    public knock(address: string, { knocks, pace = KNOCKS_PER_SECOND, port = anyPort }: IKnockOptions) {
        const start = Date.now();
        const nothing = Buffer.alloc(1);

        this.knocking = setInterval(() => {
            const due = Math.min(knocks, Math.ceil(((Date.now() - start) * pace) / 1000));

            while (this.knocks < due) {
                this.knocks++;
                this.socket.send(nothing, port(), address, () => {});
            }

            if (this.knocks >= knocks) {
                clearInterval(this.knocking);
            }
        }, TICK);
    }

    public close() {
        if (!this.closed) {
            this.closed = true;
            clearInterval(this.knocking);
            this.socket.close();
            this.callers.forEach((caller) => void caller.then((socket) => socket?.close()));
        }
    }

    private async pass(message: Buffer, from: IAddress) {
        const key = keyOf(from);

        if (!this.callers.has(key)) {
            // Anybody can write here. Only whoever knows the name of one of ours gets inside
            if (this.callers.size >= MAX_CALLERS || !this.names.has(calledBy(message) ?? '')) {
                return;
            }

            clearInterval(this.knocking);
            // Without room for another socket, the browser has more doors
            this.callers.set(
                key,
                this.receive(from).catch(() => undefined),
            );
        }

        const inside = await this.callers.get(key);

        if (inside && !this.closed) {
            inside.send(message, this.inside, HOME, () => {});
        }
    }

    private async receive({ address, port }: IAddress) {
        const inside = await bind(HOME);

        inside.on('message', (message) => {
            if (!this.closed) {
                this.socket.send(message, port, address, () => {});
            }
        });

        return inside;
    }
}

function anyPort() {
    return FIRST_PORT + Math.floor(Math.random() * PORTS);
}
