import { BlockIoError } from './block-io-error.class';

export interface IBlobInfo {
    id: string;
    size: number;
    createdAt: string;
}

export interface IBlockIoStats {
    storedSize: number;
    volumeFreeSize: number;
}

type Body = Uint8Array<ArrayBuffer> | string;

/** Metadata only takes ASCII. JSON can write any other letter as `\u00f1`, and any reader of JSON understands it */
const toHeader = (metadata: object) =>
    JSON.stringify(metadata).replace(
        /[\u007f-\uffff]/g,
        (letter) => `\\u${letter.charCodeAt(0).toString(16).padStart(4, '0')}`,
    );

/** What we need of Block IO, the service that keeps the bytes. The only place that knows its API */
export class BlockIoClient {
    constructor(
        private readonly url: string,
        private readonly token?: string,
        /** When it has too many transfers it asks to wait a second */
        private readonly retryDelay = 1000,
    ) {}

    public async upload(data: Uint8Array<ArrayBuffer>, metadata: object): Promise<IBlobInfo> {
        const response = await this.call('POST', '/blobs', { body: data, headers: this.metadata(metadata) });

        return (await response.json()) as IBlobInfo;
    }

    /** Joins several in a new one, without copying the data. They can be deleted afterwards */
    public async join(parts: string[], metadata: object): Promise<IBlobInfo> {
        const response = await this.call('POST', '/blobs/join', {
            body: JSON.stringify({ parts }),
            headers: this.metadata(metadata),
        });

        return (await response.json()) as IBlobInfo;
    }

    /** Never less than what is asked for: it fails instead */
    public async read(id: string, offset: number, length: number): Promise<Uint8Array<ArrayBuffer>> {
        const response = await this.call('GET', `/blobs/${id}`, {
            headers: { range: `bytes=${offset}-${offset + length - 1}` },
        });
        const data = new Uint8Array(await response.arrayBuffer());

        if (data.length !== length) {
            throw new BlockIoError(response.status, 'INCOMPLETE', `${data.length} bytes instead of ${length}`);
        }

        return data;
    }

    /** It is fine if it was not there */
    public async delete(id: string): Promise<void> {
        try {
            await this.call('DELETE', `/blobs/${id}`);
        } catch (error) {
            if (!(error instanceof BlockIoError && error.status === 404)) {
                throw error;
            }
        }
    }

    public async list(after?: string): Promise<{ data: string[]; next?: string }> {
        const query = new URLSearchParams({ limit: '1000', ...(after && { after }) });
        const response = await this.call('GET', `/blobs?${query}`);
        const { data, nextPageToken } = (await response.json()) as { data: string[]; nextPageToken?: string | null };

        return { data, next: nextPageToken ?? undefined };
    }

    /** What was written in it, if it was JSON, and when */
    public async info(id: string): Promise<{ createdAt: Date; metadata: Record<string, unknown> }> {
        const { headers } = await this.call('HEAD', `/blobs/${id}`);
        let metadata: Record<string, unknown> = {};

        try {
            metadata = JSON.parse(headers.get('x-blob-metadata') || '{}');
        } catch {
            // Of someone else
        }

        return { createdAt: new Date(headers.get('x-blob-created-at')!), metadata };
    }

    public async stats(): Promise<IBlockIoStats> {
        return (await (await this.call('GET', '/stats')).json()) as IBlockIoStats;
    }

    private metadata(metadata: object) {
        return { 'x-blob-metadata': toHeader(metadata) };
    }

    private async call(
        method: string,
        path: string,
        { body, headers = {} }: { body?: Body; headers?: Record<string, string> } = {},
        retries = 5,
    ): Promise<Response> {
        const response = await fetch(`${this.url}${path}`, {
            method,
            body,
            headers: { ...headers, ...(this.token && { authorization: `Bearer ${this.token}` }) },
            signal: AbortSignal.timeout(120_000),
        });

        if (response.ok) {
            return response;
        }

        // HEAD has no body
        const { code = 'UNKNOWN', reason = '' } = (await response.json().catch(() => ({}))) as {
            code?: string;
            reason?: string;
        };

        if (code === 'TOO_MANY_TRANSFERS' && retries > 0) {
            await new Promise((resolve) => setTimeout(resolve, this.retryDelay));

            return this.call(method, path, { body, headers }, retries - 1);
        }

        throw new BlockIoError(response.status, code, reason);
    }
}
