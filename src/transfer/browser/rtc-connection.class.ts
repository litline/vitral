import { TransferAnswer, TransferRequest } from '../protocol/messages.type';
import { natOf } from '../protocol/nat-of.function';
import { FRAME_SIZE } from '../protocol/parts.function';

import { IConnection, IPartRequest } from './connection.interface';
import { Doors, ILane } from './doors.class';
import { ConnectionBlockedError, ConnectionLostError, PartError } from './errors';
import { IPeer, isOver, once, openPeer } from './open-peer.function';
import { sha256 } from './sha256.function';

/** Bytes waiting to leave: enough to never stop, and few to know how it is going */
const MAX_BUFFERED = 1024 * 1024;
const LOW_BUFFERED = 256 * 1024;

const OPENING_TIMEOUT = 15_000;
/** No STUN server has answered: only what is near can open, and it does it at once */
const NEAR_TIMEOUT = 5000;
/** Without a single byte moving, the connection is dead even if nobody has said it */
const SILENCE_TIMEOUT = 30_000;

type Answer<T extends TransferAnswer['type']> = Extract<TransferAnswer, { type: T }>;

interface IExchange {
    id: number;
    onBinary(data: Uint8Array): void;
    resolve(answer: TransferAnswer): void;
    reject(error: Error): void;
}

/** Direct connection with the transfer service (WebRTC) */
export class RtcConnection implements IConnection {
    private exchange?: IExchange;
    private lastId = 0;
    private lost = false;
    /** Last time something moved, and how much was waiting to leave then */
    private alive = 0;
    private buffered = 0;

    private readonly peer: RTCPeerConnection;
    private readonly channel: RTCDataChannel;
    private readonly leave: () => void;

    private constructor({ peer, channel, leave }: ILane) {
        this.peer = peer;
        this.channel = channel;
        this.leave = leave;
        channel.binaryType = 'arraybuffer';
        channel.bufferedAmountLowThreshold = LOW_BUFFERED;
        channel.addEventListener('message', ({ data }) => this.receive(data));
        channel.addEventListener('close', () => this.close());
        peer.addEventListener('connectionstatechange', () => isOver(peer) && this.close());
    }

    /**
     * `connect` gives our description to the API, and returns the one of the transfer service. With `doors`, it also opens
     * from the networks that give each call another port: only with a service that knows of them, not between browsers
     */
    public static async open(
        stunUrls: string[],
        connect: (sdp: string) => Promise<string>,
        doors?: Doors,
    ): Promise<RtcConnection> {
        const lane = await doors?.join();

        if (lane) {
            return new RtcConnection(lane);
        }

        const first = await openPeer(stunUrls);

        const { nat } = natOf(first.peer.localDescription!.sdp);

        if (doors && nat === 'variable') {
            return new RtcConnection(await doors.open(first, connect));
        }

        return this.connect(first, connect, stunUrls.length && nat === 'unknown' ? NEAR_TIMEOUT : OPENING_TIMEOUT);
    }

    private static async connect({ peer, channel }: IPeer, connect: (sdp: string) => Promise<string>, patience: number) {
        const connection = new RtcConnection({ peer, channel, leave: () => peer.close() });

        try {
            await peer.setRemoteDescription({ type: 'answer', sdp: await connect(peer.localDescription!.sdp) });

            const settled = () => channel.readyState === 'open' || connection.lost;
            await Promise.race([
                once(channel, 'open', patience, settled),
                once(peer, 'connectionstatechange', patience, settled),
            ]);

            if (channel.readyState !== 'open') {
                throw new ConnectionBlockedError();
            }

            return connection;
        } catch (error) {
            peer.close();
            throw error;
        }
    }

    public async get({ token, part, onBytes }: IPartRequest, length: number) {
        const data = new Uint8Array(length);
        let received = 0;
        const answer = await this.ask<'sent'>({ type: 'get', id: ++this.lastId, token, part }, (bytes) => {
            // More than what was asked for is noticed at the end
            if (received + bytes.length <= length) {
                data.set(bytes, received);
            }

            received += bytes.length;
            onBytes(bytes.length);
        });

        if (received !== length || answer.sha256 !== (await sha256(data))) {
            throw new PartError('CORRUPT');
        }

        return data;
    }

    public async put({ token, part, onBytes }: IPartRequest, data: Uint8Array<ArrayBuffer>) {
        const hash = await sha256(data);
        const id = ++this.lastId;
        const stored = this.ask<'stored'>({ type: 'put', id, token, part, sha256: hash });

        await Promise.all([stored, this.send(id, data, onBytes)]);
    }

    public async roundTrip() {
        const stats = await this.peer.getStats();
        let seconds: number | undefined;

        stats.forEach((report) => {
            if (report.type === 'candidate-pair' && report.nominated && report.currentRoundTripTime) {
                seconds = report.currentRoundTripTime;
            }
        });

        return seconds && seconds * 1000;
    }

    public close() {
        // Only once: others may go on through the same way
        if (!this.lost) {
            this.lost = true;
            this.leave();
        }

        this.exchange?.reject(new ConnectionLostError());
    }

    private async ask<T extends 'sent' | 'stored'>(
        request: TransferRequest,
        onBinary: IExchange['onBinary'] = () => {},
    ): Promise<Answer<T>> {
        this.alive = Date.now();
        const silence = setInterval(() => this.listen(), 1000);

        try {
            return (await new Promise<TransferAnswer>((resolve, reject) => {
                this.exchange = { id: request.id, onBinary, resolve, reject };
                this.write(JSON.stringify(request));
            })) as Answer<T>;
        } finally {
            clearInterval(silence);
            this.exchange = undefined;
        }
    }

    /** Sends while it is the current part: the service can refuse it halfway */
    private async send(id: number, data: Uint8Array<ArrayBuffer>, onBytes: IPartRequest['onBytes']) {
        for (let offset = 0; offset < data.length; offset += FRAME_SIZE) {
            if (this.channel.bufferedAmount > MAX_BUFFERED) {
                await once(
                    this.channel,
                    'bufferedamountlow',
                    SILENCE_TIMEOUT,
                    () => this.lost || this.channel.bufferedAmount <= LOW_BUFFERED,
                );
            }

            // One frame more would be taken as part of the next one
            if (this.exchange?.id !== id) {
                return;
            }

            const frame = data.subarray(offset, offset + FRAME_SIZE);

            this.write(frame);
            onBytes(frame.length);
        }
    }

    private write(data: string | Uint8Array<ArrayBuffer>) {
        if (this.lost || this.channel.readyState !== 'open') {
            this.close();
            return;
        }

        this.channel.send(data as string);
    }

    private receive(data: string | ArrayBuffer) {
        this.alive = Date.now();

        if (typeof data !== 'string') {
            this.exchange?.onBinary(new Uint8Array(data));
            return;
        }

        const answer = JSON.parse(data) as TransferAnswer;

        // The answer of a part that is not waited for anymore
        if (answer.id !== this.exchange?.id) {
            return;
        }

        if (answer.type === 'error') {
            this.exchange.reject(new PartError(answer.code));
        } else {
            this.exchange.resolve(answer);
        }
    }

    private listen() {
        const { bufferedAmount } = this.channel;

        if (bufferedAmount !== this.buffered) {
            this.buffered = bufferedAmount;
            this.alive = Date.now();
        } else if (Date.now() - this.alive > SILENCE_TIMEOUT) {
            this.close();
        }
    }
}
