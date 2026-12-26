import { TransferAnswer, TransferRequest } from '../protocol/messages.type';
import { FRAME_SIZE } from '../protocol/parts.function';

import { IConnection, IPartRequest } from './connection.interface';
import { ConnectionBlockedError, ConnectionLostError, PartError } from './errors';
import { sha256 } from './sha256.function';

/** Bytes waiting to leave: enough to never stop, and few to know how it is going */
const MAX_BUFFERED = 1024 * 1024;
const LOW_BUFFERED = 256 * 1024;

/** The addresses of this side are found in much less, unless a STUN server does not answer */
const GATHERING_TIMEOUT = 2500;
const OPENING_TIMEOUT = 15_000;
/** Without a single byte moving, the connection is dead even if nobody has said it */
const SILENCE_TIMEOUT = 30_000;

type Answer<T extends TransferAnswer['type']> = Extract<TransferAnswer, { type: T }>;

interface IExchange {
    id: number;
    onBinary(data: Uint8Array): void;
    resolve(answer: TransferAnswer): void;
    reject(error: Error): void;
}

const once = (target: EventTarget, type: string, milliseconds: number, check: () => boolean) =>
    new Promise<boolean>((resolve) => {
        const finish = (done: boolean) => {
            clearTimeout(timer);
            target.removeEventListener(type, look);
            resolve(done);
        };
        const look = () => check() && finish(true);
        const timer = setTimeout(() => finish(false), milliseconds);

        target.addEventListener(type, look);
        look();
    });

/** Direct connection with the transfer service (WebRTC) */
export class RtcConnection implements IConnection {
    private exchange?: IExchange;
    private lastId = 0;
    private lost = false;
    /** Last time something moved, and how much was waiting to leave then */
    private alive = 0;
    private buffered = 0;

    private constructor(
        private readonly peer: RTCPeerConnection,
        private readonly channel: RTCDataChannel,
    ) {
        channel.binaryType = 'arraybuffer';
        channel.bufferedAmountLowThreshold = LOW_BUFFERED;
        channel.addEventListener('message', ({ data }) => this.receive(data));
        channel.addEventListener('close', () => this.close());
        peer.addEventListener('connectionstatechange', () => {
            // It could come back from `disconnected`, but opening another one is faster than waiting
            if (['closed', 'disconnected', 'failed'].includes(peer.connectionState)) {
                this.close();
            }
        });
    }

    /** `connect` gives our description to the API, and returns the one of the transfer service */
    public static async open(stunUrls: string[], connect: (sdp: string) => Promise<string>): Promise<RtcConnection> {
        const peer = new RTCPeerConnection({ iceServers: stunUrls.length ? [{ urls: stunUrls }] : [] });

        try {
            const channel = peer.createDataChannel('parts');
            const connection = new RtcConnection(peer, channel);

            await peer.setLocalDescription();
            await once(peer, 'icegatheringstatechange', GATHERING_TIMEOUT, () => peer.iceGatheringState === 'complete');
            await peer.setRemoteDescription({ type: 'answer', sdp: await connect(peer.localDescription!.sdp) });

            const settled = () => channel.readyState === 'open' || connection.lost;
            await Promise.race([
                once(channel, 'open', OPENING_TIMEOUT, settled),
                once(peer, 'connectionstatechange', OPENING_TIMEOUT, settled),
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
        this.lost = true;
        this.peer.close();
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
