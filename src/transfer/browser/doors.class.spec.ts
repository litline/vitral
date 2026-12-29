import { DOORS, doorOf, readDoors, writeDoors } from '../protocol/doors.function';

import { Doors } from './doors.class';
import { ConnectionBlockedError } from './errors';
import { RtcConnection } from './rtc-connection.class';

const fingerprint = Array(32).fill('AB').join(':');
const describeOf = (name: string, more = '') =>
    `v=0\r\na=ice-ufrag:${name}\r\na=ice-pwd:${'p'.repeat(24)}\r\na=fingerprint:sha-256 ${fingerprint}\r\n${more}`;
const seen = (...ports: number[]) =>
    ports.map((port) => `a=candidate:1 1 udp 1 203.0.113.7 ${port} typ srflx raddr 0.0.0.0 rport 0\r\n`).join('');

class FakeChannel extends EventTarget {
    public readyState = 'connecting';
    public bufferedAmount = 0;
    public close = vi.fn();
    public send = vi.fn();

    public open() {
        this.readyState = 'open';
        this.dispatchEvent(new Event('open'));
    }
}

class FakePeer extends EventTarget {
    public static all: FakePeer[] = [];
    public static candidates = seen(1, 2);
    /** The one that gets through, by its place. The first one is the usual connection */
    public static winner = -1;

    public readonly channels: FakeChannel[] = [];
    public readonly index = FakePeer.all.push(this) - 1;
    public connectionState = 'new';
    public iceGatheringState = 'complete';
    public localDescription?: { sdp: string };
    public remote?: string;
    public close = vi.fn();

    constructor(private readonly configuration: RTCConfiguration) {
        super();
    }

    public createDataChannel() {
        const channel = new FakeChannel();

        if (this.channels.push(channel) > 1) {
            setTimeout(() => channel.open());
        }

        return channel;
    }

    public async setLocalDescription() {
        const outside = this.configuration.iceServers!.length ? FakePeer.candidates : '';
        this.localDescription = { sdp: describeOf(`name${this.index}`, outside) };
    }

    public async setRemoteDescription({ sdp }: { sdp: string }) {
        this.remote = sdp;

        if (this.index === FakePeer.winner) {
            setTimeout(() => this.channels[0].open());
        }
    }

    public become(state: string) {
        this.connectionState = state;
        this.dispatchEvent(new Event('connectionstatechange'));
    }
}

describe('Doors', () => {
    const at = { address: '198.51.100.4', port: 5000 };
    /** A service that knows of them */
    const connect = vi.fn();
    let doors: Doors;
    const open = () => RtcConnection.open(['stun:a', 'stun:b'], connect, doors);
    const winner = () => FakePeer.all[FakePeer.winner];

    beforeEach(() => {
        FakePeer.all = [];
        FakePeer.candidates = seen(1, 2);
        FakePeer.winner = 5;
        vi.stubGlobal('RTCPeerConnection', FakePeer);
        doors = new Doors();
        connect.mockImplementation(async (sdp: string) =>
            writeDoors(
                describeOf('service'),
                readDoors(sdp).doors.map((door) => ({ ...door, ufrag: `for-${door.ufrag}` })),
                at,
            ),
        );
    });
    afterEach(() => {
        vi.useRealTimers();
        vi.unstubAllGlobals();
    });

    it('should not use them when the network says where to call', async () => {
        FakePeer.candidates = seen(1);
        FakePeer.winner = 0;
        await open();

        expect(FakePeer.all).toHaveLength(1);
        expect(connect).toHaveBeenCalledExactlyOnceWith(FakePeer.all[0].localDescription!.sdp);
    });

    it('should not use them between browsers', async () => {
        FakePeer.winner = 0;
        await RtcConnection.open(['stun:a'], connect);

        expect(FakePeer.all).toHaveLength(1);
    });

    it('should call from many places, and keep the one that opens', async () => {
        await open();

        expect(FakePeer.all).toHaveLength(DOORS + 1);
        expect(readDoors(connect.mock.calls[0][0]).doors).toHaveLength(DOORS);
        expect(FakePeer.all[0].remote).toBe(describeOf('service'));
        expect(doorOf(winner().remote!)!.ufrag).toBe('for-name5');
        expect(winner().remote).toContain(' 198.51.100.4 5000 typ srflx');
        expect(FakePeer.all.filter(({ close }) => !close.mock.calls.length)).toStrictEqual([winner()]);
    });

    it('should share it, until the last one leaves', async () => {
        const [one, two] = await Promise.all([open(), open()]);
        const three = await open();
        expect(connect).toHaveBeenCalledOnce();
        expect(winner().channels).toHaveLength(3);

        one.close();
        one.close();
        two.close();
        expect(winner().channels.filter(({ close }) => close.mock.calls.length)).toHaveLength(2);
        expect(winner().close).not.toHaveBeenCalled();
        three.close();
        expect(winner().close).toHaveBeenCalledOnce();

        FakePeer.winner = FakePeer.all.length + 1;
        await open();
        expect(connect).toHaveBeenCalledTimes(2);
    });

    it('should look for another one when it is lost', async () => {
        const connection = await open();
        winner().become('disconnected');
        await expect(connection.get({ token: '', part: 0, onBytes: vi.fn() }, 1)).rejects.toThrow('Connection lost');

        FakePeer.winner = FakePeer.all.length;
        await open();
        expect(connect).toHaveBeenCalledTimes(2);
    });

    it.each([
        ['nobody is found', 10_000, undefined],
        ['the service can not look for them now', 4000, async () => describeOf('service')],
        // An older one gives back the lines that it does not know
        ['the service does not know of them', 4000, async (sdp: string) => sdp],
    ])('should say soon that it is blocked when %s', async (_, time, answer) => {
        vi.useFakeTimers();
        FakePeer.winner = -1;

        if (answer) {
            connect.mockImplementation(answer);
        }

        let failed: unknown[] = [];
        void Promise.all([open(), open()].map((one) => one.catch((error) => error))).then((errors) => (failed = errors));
        await vi.advanceTimersByTimeAsync(time - 100);
        expect(failed).toHaveLength(0);
        await vi.advanceTimersByTimeAsync(200);

        expect(failed).toStrictEqual([new ConnectionBlockedError(), new ConnectionBlockedError()]);
        expect(FakePeer.all.every(({ close }) => close.mock.calls.length)).toBe(true);
    });

    it('should not wait long when UDP does not go through', async () => {
        vi.useFakeTimers();
        FakePeer.candidates = '';
        FakePeer.winner = -1;
        const blocked = expect(open()).rejects.toBeInstanceOf(ConnectionBlockedError);
        await vi.advanceTimersByTimeAsync(5100);

        await blocked;
        expect(FakePeer.all).toHaveLength(1);
    });

    it('should tell when the API does not answer', async () => {
        connect.mockRejectedValue(new TypeError('down'));

        await expect(open()).rejects.toThrow('down');
        expect(FakePeer.all.every(({ close }) => close.mock.calls.length)).toBe(true);
    });
});
