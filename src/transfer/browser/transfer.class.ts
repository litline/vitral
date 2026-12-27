import { PART_SIZE, partCount, partLength } from '../protocol/parts.function';

import { IConnection } from './connection.interface';
import { toFailure, TransferFailure } from './errors';
import { IPartJob, PartQueue } from './part-queue.class';

/**
 * - `waiting`: its turn has not arrived, or it is asking the API
 * - `working`: its parts are moving
 * - `finishing`: every part has passed
 * - `choosing`: the user has to say where to save it
 * - `paused`, `failed`: it can go on with `start`
 */
export type TransferStatus = 'waiting' | 'working' | 'finishing' | 'choosing' | 'paused' | 'failed' | 'done';

export interface ITransferView {
    id: string;
    kind: 'download' | 'upload';
    name: string;
    size: number;
    status: TransferStatus;
    failure?: TransferFailure;
    parts: number;
    done: number[];
    active: number[];
    /** Bytes that have passed, also of the parts that are halfway */
    bytes: number;
    /** There is a copy in the browser, which can be deleted once the user has the file */
    copy: boolean;
}

/** What uploads and downloads have in common: which parts are left, and going on after a pause or a failure */
export abstract class Transfer implements IPartJob {
    public readonly id = crypto.randomUUID();

    protected token = '';
    /** The API says it. This is only for what is seen before */
    protected partSize = PART_SIZE;
    protected readonly done = new Set<number>();
    protected signal = new AbortController().signal;

    private aborter = new AbortController();
    /** Bytes of the parts that are moving */
    private readonly active = new Map<number, number>();
    private pending: number[] = [];
    protected status: TransferStatus = 'waiting';
    private failure?: TransferFailure;

    constructor(
        protected readonly queue: PartQueue,
        /** Something changed in `view`. It is called hundreds of times per second */
        private readonly onChange: (status: boolean) => void,
    ) {}

    public abstract readonly kind: 'download' | 'upload';
    public abstract readonly name: string;
    public abstract readonly size: number;

    public get left() {
        return this.pending.length;
    }

    public get copy() {
        return false;
    }

    /** The same as in `view`, which is slow with thousands of them */
    public get current() {
        return this.status;
    }

    public get view(): ITransferView {
        const { id, kind, name, size, status, failure } = this;
        const length = (part: number) => this.lengthOf(part);

        return {
            id,
            kind,
            name,
            size,
            status,
            failure,
            copy: this.copy,
            parts: this.count,
            done: [...this.done],
            active: [...this.active.keys()],
            bytes:
                [...this.done].reduce((sum, part) => sum + length(part), 0) +
                [...this.active].reduce((sum, [part, bytes]) => sum + Math.min(bytes, length(part)), 0),
        };
    }

    /** Also goes on with one that was paused or failed */
    public async start() {
        this.aborter = new AbortController();
        const signal = (this.signal = this.aborter.signal);

        this.show('waiting');

        try {
            await this.prepare();

            // It was paused meanwhile, or the user has to choose something first
            if (signal.aborted || this.status !== 'waiting') {
                return;
            }

            this.pending = Array.from({ length: this.count }, (_, part) => part).filter((part) => !this.done.has(part));

            if (this.pending.length) {
                this.queue.add(this);
            } else {
                await this.end();
            }
        } catch (error) {
            if (!signal.aborted) {
                this.fail(error);
            }
        }
    }

    public pause() {
        if (this.status === 'waiting' || this.status === 'working') {
            this.stop();
            this.show('paused');
        }
    }

    /** It will go on when its turn arrives */
    public wait() {
        if (this.status === 'paused' || this.status === 'failed') {
            this.show('waiting');
        }
    }

    /** Forgets it: what had arrived is deleted */
    public async cancel() {
        this.stop();
        await this.discard();
    }

    public next() {
        const index = this.pending.findIndex((part) => this.allowed(part));

        return index < 0 ? undefined : this.pending.splice(index, 1)[0];
    }

    public giveBack(part: number) {
        this.pending.push(part);
        this.pending.sort((a, b) => a - b);
    }

    public async run(part: number, connection: IConnection) {
        const { signal } = this;

        this.active.set(part, 0);
        this.show('working');

        try {
            await this.move(connection, {
                token: this.token,
                part,
                onBytes: (bytes) => {
                    this.queue.count(bytes);

                    if (!signal.aborted) {
                        this.active.set(part, (this.active.get(part) ?? 0) + bytes);
                        this.show();
                    }
                },
            });
        } finally {
            if (!signal.aborted) {
                this.active.delete(part);
            }
        }

        // Another one was the last
        if (signal.aborted || this.status === 'finishing') {
            return;
        }

        this.done.add(part);
        this.show();

        if (this.done.size === this.count) {
            this.queue.finish(this);
            void this.end();
        }
    }

    public abstract renew(): Promise<void>;

    public fail(error: unknown) {
        this.stop();
        this.failure = toFailure(error);
        this.show('failed');
    }

    /** Asks the API for the permission, and finds out what is already done */
    protected abstract prepare(): Promise<void>;
    protected abstract move(
        connection: IConnection,
        request: Parameters<IConnection['get']>[0],
    ): Promise<void>;
    /** Every part has passed */
    protected abstract finish(): Promise<void>;
    protected abstract discard(): Promise<void>;

    protected get count() {
        return partCount(this.size, this.partSize);
    }

    protected lengthOf(part: number) {
        return partLength(this.size, this.partSize, part);
    }

    /** Some have to wait for the ones before */
    protected allowed(_part: number) {
        return true;
    }

    protected show(status = this.status) {
        if (status !== 'failed') {
            this.failure = undefined;
        }

        const changed = status !== this.status;

        this.status = status;
        this.onChange(changed);
    }

    private async end() {
        const { signal } = this;

        this.show('finishing');

        try {
            await this.finish();

            if (!signal.aborted) {
                this.show('done');
            }
        } catch (error) {
            if (!signal.aborted) {
                this.fail(error);
            }
        }
    }

    private stop() {
        this.aborter.abort();
        this.active.clear();
        this.queue.remove(this);
    }
}
