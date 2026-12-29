import { createSocket, Socket } from 'node:dgram';

import { freePort, Front } from './front.class';
import { askAddress, calledBy, readAddress } from './stun.function';

const HOME = '127.0.0.1';
const sockets: Socket[] = [];
const fronts: Front[] = [];

async function listen(port = 0) {
    const socket = createSocket('udp4');
    sockets.push(socket);
    await new Promise<void>((resolve) => socket.bind(port, HOME, resolve));

    return { socket, port: socket.address().port };
}

/** A STUN server that says `seen`, or the truth */
async function stun(seen?: number) {
    const { socket, port } = await listen();

    socket.on('message', (message, from) => {
        const value = Buffer.from([0, 0x20, 0, 8, 0, 1, 0, 0, 127 ^ 0x21, 0x12, 0xa4, 1 ^ 0x42]);
        const answer = Buffer.concat([message, value]);
        value.writeUInt16BE((seen ?? from.port) ^ 0x2112, 6);
        value.copy(answer, 20);
        answer.writeUInt16BE(0x0101, 0);
        answer.writeUInt16BE(value.length, 2);
        socket.send(answer, from.port, from.address);
    });

    return `stun:${HOME}:${port}`;
}

/** What a browser sends to call a connection */
function call(name: string) {
    const user = Buffer.from(`${name}:me`.padEnd(8));
    const { message } = askAddress();

    return Buffer.concat([message, Buffer.from([0x80, 0x22, 0, 1, 1, 0, 0, 0]), Buffer.from([0, 6, 0, user.length]), user]);
}

const next = (socket: Socket) =>
    new Promise<{ text: Buffer; port: number }>((resolve) =>
        socket.once('message', (text, { port }) => resolve({ text, port })),
    );

describe('Front', () => {
    const open = async (...urls: string[]) => {
        const front = await Front.open(urls);

        if (front) {
            fronts.push(front);
        }

        return front;
    };

    afterEach(() => {
        fronts.splice(0).forEach((front) => front.close());
        sockets.splice(0).forEach((socket) => socket.close());
    });

    it('should know its address, and that a variable one is of no use', async () => {
        const front = await open(await stun(), await stun(), 'turn:nothing', 'stun:');
        expect(front!.at).toStrictEqual({ address: HOME, port: expect.any(Number) });

        await expect(open(await stun(4000), await stun(4001))).resolves.toBeUndefined();
        await expect(open()).resolves.toBeUndefined();
    });

    it('should call until a door answers, and pass what comes through it in both ways', async () => {
        const front = (await open(await stun()))!;
        const door = await listen();
        const inside = await listen(await freePort());
        front.serve(['name'], inside.port);

        // Nobody gets inside without a name
        door.socket.send('hello', front.at.port, HOME);
        door.socket.send(call('other'), front.at.port, HOME);
        const knocked = next(door.socket);
        front.knock(HOME, { knocks: 1_000_000, pace: 100, port: () => door.port });
        expect((await knocked).port).toBe(front.at.port);

        const arrived = next(inside.socket);
        door.socket.send(call('name'), front.at.port, HOME);
        const { text, port } = await arrived;
        expect(calledBy(text)).toBe('name');

        door.socket.removeAllListeners('message');
        const { knocks } = front;
        const back = new Promise<string>((resolve) =>
            door.socket.on('message', (message) => message.length > 1 && resolve(message.toString())),
        );
        inside.socket.send('answer', port, HOME);
        await expect(back).resolves.toBe('answer');
        await new Promise((resolve) => setTimeout(resolve, 60));
        expect(front.knocks).toBe(knocks);

        // It does not have to say its name again
        const more = next(inside.socket);
        door.socket.send('more', front.at.port, HOME);
        expect((await more).text.toString()).toBe('more');
    });

    it('should not call more than it is told', async () => {
        const front = (await open(await stun()))!;
        front.knock(HOME, { knocks: 5, pace: 10_000 });
        await vi.waitFor(() => expect(front.knocks).toBe(5));
        await new Promise((resolve) => setTimeout(resolve, 60));

        expect(front.knocks).toBe(5);
    });
});

describe('STUN', () => {
    it('should not read what it is not', () => {
        const { message } = askAddress();

        expect(readAddress(message)).toBeUndefined();
        expect(readAddress(Buffer.from('short'))).toBeUndefined();
        expect(calledBy(message)).toBeUndefined();
        // It says that it is longer than it is
        expect(calledBy(Buffer.concat([message, Buffer.from([0, 6, 0, 200, 1])]))).toBeUndefined();
    });
});
