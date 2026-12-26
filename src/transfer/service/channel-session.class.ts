import { createHash } from 'node:crypto';

import { BlockIoClient } from '../../block-io/block-io-client.class';
import { BlockIoError } from '../../block-io/block-io-error.class';

import { readGrant } from '../protocol/grant-token.function';
import { DownloadGrant, UploadGrant } from '../protocol/grant.type';
import { IStoredPart } from '../protocol/link.type';
import { TransferAnswer, TransferErrorCode, TransferRequest } from '../protocol/messages.type';
import { FRAME_SIZE, partCount, partLength } from '../protocol/parts.function';

/** What we need of a data channel */
export interface IChannel {
    sendText(text: string): void;
    sendBinary(data: Uint8Array): void;
    /** Bytes that have not left yet */
    buffered(): number;
    /** Resolves when there is room again, and rejects when the channel closes */
    drained(): Promise<void>;
}

export interface ISessionOptions {
    secret: string;
    blockIo: Pick<BlockIoClient, 'delete' | 'read' | 'upload'>;
    /** Tells the API. `false`: it already had it. `undefined`: the upload does not exist anymore */
    store(upload: string, part: IStoredPart): Promise<boolean | undefined>;
    onError(error: unknown): void;
}

/** Bytes waiting to leave. More only makes the answer slower, and takes memory */
const MAX_BUFFERED = 1024 * 1024;

class Refused extends Error {
    constructor(public readonly code: TransferErrorCode) {
        super(code);
    }
}

const sha256 = (data: Uint8Array) => createHash('sha256').update(data).digest('hex');

interface IReceiving {
    request: Extract<TransferRequest, { type: 'put' }>;
    grant: UploadGrant;
    data: Uint8Array<ArrayBuffer>;
    received: number;
}

/**
 * One data channel: parts that go and parts that come, one at a time. It only does what a token signed by the API says,
 * and a part is never given as good until it is in Block IO and in the database
 */
export class ChannelSession {
    private receiving?: IReceiving;
    /** Bytes of a part that was refused, which were already on their way */
    private busy = false;

    constructor(
        private readonly channel: IChannel,
        private readonly user: string,
        private readonly options: ISessionOptions,
    ) {}

    /** Whatever arrives. A string is a request, and bytes are of the part of the last one */
    public async receive(message: string | Uint8Array): Promise<void> {
        if (typeof message !== 'string') {
            return this.bytes(message);
        }

        let request: TransferRequest | undefined;

        try {
            request = JSON.parse(message) as TransferRequest;
            await this.request(request);
        } catch (error) {
            this.fail(request?.id ?? 0, error);
        }
    }

    private async request(request: TransferRequest) {
        // A new request is what the browser does when it stops waiting for the one before
        this.receiving = undefined;

        if (this.busy) {
            throw new Refused('BAD_REQUEST');
        }

        if (request.type === 'get') {
            return this.exclusive(() => this.send(request));
        }

        const grant = this.grant(request, 'upload') as UploadGrant;

        this.receiving = {
            request,
            grant,
            data: new Uint8Array(partLength(grant.size, grant.partSize, request.part)),
            received: 0,
        };
    }

    private grant({ token, part }: TransferRequest, kind: 'download' | 'upload') {
        const grant = readGrant(String(token), this.options.secret);

        // The token of someone else is of no use in our connection
        if (grant?.kind !== kind || grant.user !== this.user) {
            throw new Refused('FORBIDDEN');
        }

        if (!Number.isInteger(part) || part < 0 || part >= partCount(grant.size, grant.partSize)) {
            throw new Refused('BAD_REQUEST');
        }

        return grant;
    }

    private async send(request: TransferRequest) {
        const { blob, size, partSize } = this.grant(request, 'download') as DownloadGrant;
        const data = await this.options.blockIo.read(
            blob,
            request.part * partSize,
            partLength(size, partSize, request.part),
        );

        for (let offset = 0; offset < data.length; offset += FRAME_SIZE) {
            if (this.channel.buffered() > MAX_BUFFERED) {
                await this.channel.drained();
            }

            this.channel.sendBinary(data.subarray(offset, offset + FRAME_SIZE));
        }

        this.answer({ type: 'sent', id: request.id, sha256: sha256(data) });
    }

    private async bytes(bytes: Uint8Array) {
        const { receiving } = this;

        if (!receiving) {
            return;
        }

        const { data, request } = receiving;

        if (receiving.received + bytes.length > data.length) {
            this.receiving = undefined;
            this.fail(request.id, new Refused('BAD_REQUEST'));
            return;
        }

        data.set(bytes, receiving.received);
        receiving.received += bytes.length;

        if (receiving.received < data.length) {
            return;
        }

        this.receiving = undefined;

        try {
            await this.exclusive(() => this.save(receiving));
        } catch (error) {
            this.fail(request.id, error);
        }
    }

    private async save({ request, grant, data }: IReceiving) {
        const { blockIo, store } = this.options;
        const hash = sha256(data);

        if (hash !== request.sha256) {
            throw new Refused('CORRUPT');
        }

        const { id: blob, size } = await blockIo.upload(data, {
            app: 'vitral',
            kind: 'part',
            upload: grant.upload,
            part: request.part,
        });
        const forget = () => blockIo.delete(blob).catch(this.options.onError);
        let needed: boolean | undefined;

        try {
            needed = await store(grant.upload, { number: request.part, blob, size, sha256: hash });
        } catch (error) {
            // It may have been noted, and only the answer was lost. If not, the cleaning of the API deletes it
            throw Object.assign(new Refused('UNAVAILABLE'), { cause: error });
        }

        if (!needed) {
            await forget();
        }

        if (needed === undefined) {
            throw new Refused('NOT_FOUND');
        }

        this.answer({ type: 'stored', id: request.id });
    }

    private async exclusive(work: () => Promise<void>) {
        this.busy = true;

        try {
            await work();
        } finally {
            this.busy = false;
        }
    }

    private answer(answer: TransferAnswer) {
        this.channel.sendText(JSON.stringify(answer));
    }

    private fail(id: number, error: unknown) {
        if (!(error instanceof Refused) || error.cause) {
            this.options.onError(error);
        }

        try {
            this.answer({ type: 'error', id, code: this.code(error) });
        } catch {
            // The channel is closed: nobody is there to know it
        }
    }

    private code(error: unknown): TransferErrorCode {
        if (error instanceof Refused) {
            return error.code;
        }

        if (error instanceof SyntaxError) {
            return 'BAD_REQUEST';
        }

        if (error instanceof BlockIoError && (error.code === 'NO_SPACE' || error.code === 'NOT_FOUND')) {
            return error.code;
        }

        return 'UNAVAILABLE';
    }
}
