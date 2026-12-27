import { createHash } from 'node:crypto';

import { ConnectionBlockedError, ConnectionLostError, PartError } from './errors';
import { RtcConnection } from './rtc-connection.class';

const hash = (data: Uint8Array) => createHash('sha256').update(data).digest('hex');

class FakeChannel extends EventTarget {
    public readyState = 'connecting';
    public bufferedAmount = 0;
    public readonly sent: (string | Uint8Array)[] = [];
    public onSend = (_: string | Uint8Array) => {};

    public send(data: string | Uint8Array) {
        this.sent.push(data);
        this.onSend(data);
    }

    public say(data: object | Uint8Array) {
        const message = data instanceof Uint8Array ? data.slice().buffer : JSON.stringify(data);
        this.dispatchEvent(new MessageEvent('message', { data: message }));
    }
}

class FakePeer extends EventTarget {
    public static last: FakePeer;
    /** What happens when both sides know each other */
    public static state = 'connected';

    public readonly channel = new FakeChannel();
    public readonly localDescription = { sdp: 'offer' };
    public connectionState = 'new';
    public iceGatheringState = 'gathering';

    constructor(public readonly configuration: unknown) {
        super();
        FakePeer.last = this;
    }

    public createDataChannel = () => this.channel;
    public getStats = async () => new Map([['a', { type: 'candidate-pair', nominated: true, currentRoundTripTime: 0.02 }]]);

    public async setLocalDescription() {
        setTimeout(() => {
            this.iceGatheringState = 'complete';
            this.dispatchEvent(new Event('icegatheringstatechange'));
        });
    }

    public async setRemoteDescription({ sdp }: { sdp: string }) {
        expect(sdp).toBe('answer');
        setTimeout(() => this.become(FakePeer.state));
    }

    public become(state: string) {
        this.connectionState = state;

        if (state === 'connected') {
            this.channel.readyState = 'open';
            this.channel.dispatchEvent(new Event('open'));
        }

        this.dispatchEvent(new Event('connectionstatechange'));
    }

    public close = vi.fn();
}

describe('RtcConnection', () => {
    const onBytes = vi.fn();
    const request = { token: 'token', part: 3, onBytes };
    const data = Uint8Array.from({ length: 150_000 }, (_, index) => index % 251);
    const connect = async () => 'answer';

    const open = async () => {
        const connection = await RtcConnection.open(['stun:a'], connect);

        return { connection, channel: FakePeer.last.channel };
    };

    beforeEach(() => {
        FakePeer.state = 'connected';
        vi.stubGlobal('RTCPeerConnection', FakePeer);
    });
    afterEach(() => vi.unstubAllGlobals());

    it('should give the API a description with all its addresses', async () => {
        const seen = vi.fn(async (_sdp: string) => {
            expect(FakePeer.last.iceGatheringState).toBe('complete');
            return 'answer';
        });
        const connection = await RtcConnection.open(['stun:a'], seen);

        expect(seen).toHaveBeenCalledWith('offer');
        expect(FakePeer.last.configuration).toStrictEqual({ iceServers: [{ urls: ['stun:a'] }] });
        await expect(connection.roundTrip()).resolves.toBe(20);
    });

    it('should tell a network that does not let from an API that does not answer', async () => {
        FakePeer.state = 'failed';
        await expect(open()).rejects.toBeInstanceOf(ConnectionBlockedError);
        await expect(RtcConnection.open([], () => Promise.reject(new TypeError('down')))).rejects.toThrow('down');
        expect(FakePeer.last.close).toHaveBeenCalled();
    });

    it('should receive a part and check it', async () => {
        const { connection, channel } = await open();
        channel.onSend = (text) => {
            const { id } = JSON.parse(text as string);
            channel.say({ type: 'sent', id: id - 1, sha256: 'of another one' });
            channel.say(data.subarray(0, 65_536));
            channel.say(data.subarray(65_536));
            channel.say({ type: 'sent', id, sha256: hash(data) });
        };

        // Not `toStrictEqual`: it goes byte by byte, and takes seconds in a busy machine
        expect(Buffer.from(await connection.get(request, data.length)).equals(data)).toBe(true);
        expect(JSON.parse(channel.sent[0] as string)).toStrictEqual({ type: 'get', id: 1, token: 'token', part: 3 });
        expect(onBytes.mock.calls).toStrictEqual([[65_536], [84_464]]);
        // One byte is missing, and one too many
        await expect(connection.get(request, data.length + 1)).rejects.toStrictEqual(new PartError('CORRUPT'));
        await expect(connection.get(request, data.length - 1)).rejects.toStrictEqual(new PartError('CORRUPT'));
    });

    it('should send a part, waiting when there is too much on its way', async () => {
        const { connection, channel } = await open();
        let waited = 0;
        channel.onSend = (message) => {
            if (typeof message !== 'string' && !waited++) {
                channel.bufferedAmount = 5_000_000;
                setTimeout(() => {
                    expect(channel.sent).toHaveLength(2);
                    channel.bufferedAmount = 0;
                    channel.dispatchEvent(new Event('bufferedamountlow'));
                }, 5);
            } else if (channel.sent.length === 4) {
                channel.say({ type: 'stored', id: 1 });
            }
        };
        await connection.put(request, data);

        const [text, ...frames] = channel.sent;
        expect(JSON.parse(text as string)).toMatchObject({ type: 'put', part: 3, sha256: hash(data) });
        expect(Buffer.concat(frames as Uint8Array[]).equals(data)).toBe(true);
    });

    it('should stop sending what is refused', async () => {
        const { connection, channel } = await open();
        channel.onSend = (message) => {
            if (typeof message !== 'string') {
                channel.bufferedAmount = 5_000_000;
                setTimeout(() => {
                    channel.say({ type: 'error', id: 1, code: 'FORBIDDEN' });
                    channel.bufferedAmount = 0;
                    channel.dispatchEvent(new Event('bufferedamountlow'));
                });
            }
        };

        await expect(connection.put(request, data)).rejects.toStrictEqual(new PartError('FORBIDDEN'));
        await new Promise((resolve) => setTimeout(resolve, 5));
        expect(channel.sent).toHaveLength(2);
    });

    it('should notice that it was lost', async () => {
        const { connection, channel } = await open();
        channel.onSend = () => setTimeout(() => FakePeer.last.become('disconnected'));

        await expect(connection.get(request, 10)).rejects.toBeInstanceOf(ConnectionLostError);
        await expect(connection.get(request, 10)).rejects.toBeInstanceOf(ConnectionLostError);
    });

    it('should not wait for ever for something that does not move', async () => {
        const { connection } = await open();
        vi.useFakeTimers();
        const lost = expect(connection.get(request, 10)).rejects.toBeInstanceOf(ConnectionLostError);
        await vi.advanceTimersByTimeAsync(32_000);
        vi.useRealTimers();

        await lost;
    });
});
