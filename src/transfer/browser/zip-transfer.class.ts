import { IConnection, IPartRequest } from './connection.interface';
import { toFailure } from './errors';
import { PartQueue } from './part-queue.class';
import { patient } from './patient.function';
import { OpenStore, StoredTransfer } from './stored-transfer.class';
import { crc32, joinCrc32 } from './zip/crc32.function';
import { IZipFile, ZipLayout } from './zip/zip-layout.class';

export interface IZipSource extends IZipFile {
    id: string;
}

export interface IPermissions {
    partSize: number;
    /** In the order they were asked for */
    tokens: string[];
}

/** For several files. It fails when one of them is not there anymore */
export type AskPermissions = (fileIds: string[]) => Promise<IPermissions>;

/** The API takes a hundred */
const ASK = 100;
/** They last five minutes: it is useless to have the ones of what will not start before */
const AHEAD = 512 * 1024 * 1024;
/** Less than what they last. By the clock of this device, which may not be the one of the API */
const FRESH = 4 * 60_000;

/**
 * Many files in a ZIP that is put together here: for the server they are downloads like any other. A file that can not
 * be downloaded stops all of it, as nobody would notice that a ZIP has one less
 */
export class ZipTransfer extends StoredTransfer {
    private layout: ZipLayout;
    /** Of the parts that are saved */
    private readonly crcs = new Map<number, number>();
    /** How many parts of each file are not saved */
    private readonly missing = new Map<number, number>();
    /** What goes between the files, and is written or being written */
    private readonly gaps = new Map<number, Promise<void>>();
    private readonly permissions = new Map<number, { token: string; until: number }>();
    private asking?: Promise<void>;
    /** One of its files is not there anymore: the ZIP that was being made is useless */
    private outdated = false;

    constructor(
        public readonly key: string,
        public readonly name: string,
        private files: IZipSource[],
        /** What there is now, to make another one */
        private readonly look: () => Promise<IZipSource[]>,
        private readonly ask: AskPermissions,
        private readonly openStore: OpenStore,
        queue: PartQueue,
        onChange: (status: boolean) => void,
    ) {
        super(queue, onChange);
        this.layout = new ZipLayout(files, this.partSize);
    }

    public get size() {
        return this.layout.size;
    }

    public get pieces() {
        return this.layout.pieces;
    }

    public async renew() {
        this.permissions.clear();

        const next = this.layout.parts.find((_, part) => !this.done.has(part));

        if (next) {
            await this.permission(next.file);
        }
    }

    public override fail(error: unknown) {
        this.outdated ||= toFailure(error) === 'NOT_FOUND';
        super.fail(error);
    }

    protected override get count() {
        return this.layout.parts.length;
    }

    protected override lengthOf(part: number) {
        return this.layout.parts[part].weight;
    }

    protected override async prepare() {
        const { signal } = this;

        if (this.outdated) {
            await this.renovate();
        }

        await super.prepare();

        if (this.store && !signal.aborted) {
            await this.fill(0);
        }
    }

    protected override allowed(part: number) {
        return this.store!.accepts?.(this.layout.parts[part].piece) ?? true;
    }

    protected async move(connection: IConnection, request: IPartRequest) {
        const store = this.store!;
        const { file, part, length, piece, offset } = this.layout.parts[request.part];
        const token = await this.permission(file);
        const data = await connection.get({ ...request, token, part }, length);
        const crc = crc32(data);

        // The bytes go to where they are written, and they are not here anymore
        await store.write(piece, offset, data);

        // It started again in another place meanwhile
        if (store !== this.store) {
            return;
        }

        const { count, gap } = this.layout.spans.get(file)!;

        if (!this.crcs.has(request.part)) {
            this.missing.set(file, (this.missing.get(file) ?? count) - 1);
        }

        this.crcs.set(request.part, crc);

        if (!this.missing.get(file) && gap !== this.layout.lastGap) {
            await this.fill(gap);
        }

        // It has the list of all of them
        if (this.crcs.size === this.count) {
            await this.fill(this.layout.lastGap);
        }
    }

    protected override async finish() {
        // Only empty files, or it was paused while it was writing
        for (let gap = 0; gap <= this.layout.lastGap; gap++) {
            await this.fill(gap);
        }

        await super.finish();
    }

    protected open() {
        const { name, size } = this;

        return this.openStore({ name, size, type: 'application/zip' });
    }

    protected override restart() {
        super.restart();
        this.crcs.clear();
        this.missing.clear();
        this.gaps.clear();
    }

    private async renovate() {
        this.files = await patient(this.look, this.signal);
        await this.store?.discard();
        this.store = undefined;
        this.divide(this.partSize);
        this.outdated = false;
    }

    /** Writes what goes between two files, once */
    private fill(gap: number) {
        const known = this.gaps.get(gap);

        // It needs the CRC of all of them
        if (known || (gap === this.layout.lastGap && this.crcs.size < this.count)) {
            return known ?? Promise.resolve();
        }

        const { piece, offset, data } = this.layout.gap(gap, (file) => this.crcOf(file));
        const writing = this.store!.write(piece, offset, data);

        this.gaps.set(gap, writing);
        writing.catch(() => this.gaps.get(gap) === writing && this.gaps.delete(gap));

        return writing;
    }

    private crcOf(file: number) {
        const { first, count } = this.layout.spans.get(file)!;

        return Array.from({ length: count }, (_, index) => first + index).reduce(
            (crc, part) => joinCrc32(crc, this.crcs.get(part)!, this.layout.parts[part].length),
            0,
        );
    }

    private async permission(file: number): Promise<string> {
        for (;;) {
            const known = this.permissions.get(file);

            if (known && known.until > Date.now()) {
                return known.token;
            }

            // Whoever comes meanwhile may need another one: it looks again
            this.asking ??= this.askFrom(file).finally(() => (this.asking = undefined));
            await this.asking;
        }
    }

    /** Also for the ones that come next: asking for thousands of small files one by one would be slower than them */
    private async askFrom(file: number) {
        const wanted: number[] = [];
        let bytes = 0;

        for (let next = file; next < this.files.length && wanted.length < ASK && bytes < AHEAD; next++) {
            const { size } = this.files[next];

            if (next === file || (size && this.missing.get(next) !== 0)) {
                wanted.push(next);
                bytes += size;
            }
        }

        const until = Date.now() + FRESH;
        const { partSize, tokens } = await patient(
            () => this.ask(wanted.map((next) => this.files[next].id)),
            this.signal,
        );

        if (partSize !== this.partSize) {
            this.divide(partSize);
        }

        wanted.forEach((next, index) => this.permissions.set(next, { token: tokens[index], until }));
    }

    /** The API divides the files in another way: what there was has other places */
    private divide(partSize: number) {
        if (this.store) {
            throw new Error('The size of the parts changed halfway');
        }

        this.partSize = partSize;
        this.layout = new ZipLayout(this.files, partSize);
        this.restart();
    }
}
