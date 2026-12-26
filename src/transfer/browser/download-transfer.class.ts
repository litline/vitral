import { Download, VitralFile } from '../../package';

import { partLength } from '../protocol/parts.function';

import { IConnection, IPartRequest } from './connection.interface';
import { PartQueue } from './part-queue.class';
import { patient } from './patient.function';
import { IDownloadStore } from './stores/download-store.interface';
import { Transfer } from './transfer.class';

/** Opens where the parts are saved. Nothing: there is no space for two copies, and the user has to choose */
export type OpenStore = (file: VitralFile) => Promise<IDownloadStore | undefined>;

/** What another visit left halfway */
export interface ISavedDownload {
    id: string;
    partSize: number;
    done: number[];
    /** Opens what was saved. It fails when it is not there anymore */
    open(): Promise<IDownloadStore>;
    remove(): Promise<void>;
}

export class DownloadTransfer extends Transfer {
    public readonly kind = 'download';
    public readonly name: string;
    public readonly size: number;

    private store?: IDownloadStore;
    /** It could be paused and started again meanwhile */
    private opening?: Promise<IDownloadStore | undefined>;
    private cancelled = false;

    constructor(
        public readonly file: VitralFile,
        private readonly download: (id: string) => Promise<Download>,
        private readonly openStore: OpenStore,
        queue: PartQueue,
        onChange: (status: boolean) => void,
        private saved?: ISavedDownload,
    ) {
        super(queue, onChange);
        this.name = file.name;
        this.size = file.size;

        if (saved) {
            this.partSize = saved.partSize;
            saved.done.forEach((part) => this.done.add(part));
            this.status = 'paused';
        }
    }

    /** What is needed to go on in another visit */
    public get progress() {
        const id = this.store?.id ?? this.saved?.id;

        return id && this.status !== 'done' ? { id, partSize: this.partSize, done: [...this.done] } : undefined;
    }

    /** Where it is saved */
    public get target() {
        return this.store?.id;
    }

    public override get copy() {
        return !!this.store?.copy;
    }

    /** The user has chosen: straight to its place, without the copy */
    public async saveIn(store: IDownloadStore) {
        this.done.clear();
        await this.store?.discard();
        this.store = store;
        this.follow(store);
        await this.start();
    }

    /** The user already has the file */
    public async release() {
        await this.store?.discard();
        this.store = undefined;
        this.show();
    }

    public async renew() {
        const { token, partSize, file } = await patient(() => this.download(this.file.id), this.signal);

        // Its parts are not the same as the ones that were saved
        if (this.saved && (partSize !== this.saved.partSize || file.hasLocation !== this.file.hasLocation)) {
            await this.forgetSaved();
        }

        this.token = token;
        this.partSize = partSize;
    }

    public override fail(error: unknown) {
        // This device got full: maybe it fits without the copy
        if (this.store?.copy && (error as Error)?.name === 'QuotaExceededError') {
            this.pause();
            void this.store.discard();
            this.store = undefined;
            this.done.clear();
            this.show('choosing');
            return;
        }

        super.fail(error);

        // What left cannot be asked for again: it would start from the beginning
        if (this.store?.broken) {
            this.store = undefined;
            this.done.clear();
        }
    }

    protected async prepare() {
        await this.renew();

        if (this.store) {
            return;
        }

        const { signal } = this;
        this.opening ??= this.open().finally(() => (this.opening = undefined));
        const store = await this.opening;

        if (store) {
            this.store = store;
            this.follow(store);
        } else if (!signal.aborted) {
            this.show('choosing');
        }
    }

    protected override allowed(part: number) {
        return this.store!.accepts?.(part) ?? true;
    }

    protected async move(connection: IConnection, request: IPartRequest) {
        const store = this.store!;
        const offset = request.part * this.partSize;
        const length = partLength(this.size, this.partSize, request.part);

        if (connection.saveFile) {
            await connection.saveFile(request, { store, offset, length });
        } else {
            await store.write(request.part, offset, await connection.get(request, length));
        }
    }

    protected finish() {
        return this.store!.finish();
    }

    protected async discard() {
        this.cancelled = true;
        await this.store?.discard();
        await this.forgetSaved();
    }

    private async open() {
        const store = (await this.openSaved()) ?? (await this.openStore(this.file));

        if (this.cancelled) {
            await store?.discard();

            return undefined;
        }

        return store;
    }

    private async openSaved() {
        try {
            const store = await this.saved?.open();

            this.saved = undefined;

            return store;
        } catch {
            // The browser deleted it: from the beginning
            await this.forgetSaved();

            return undefined;
        }
    }

    private async forgetSaved() {
        const { saved } = this;

        if (saved) {
            this.saved = undefined;
            this.done.clear();
            await saved.remove().catch(() => {});
        }
    }

    private follow(store: IDownloadStore) {
        store.onRoom = () => this.queue.wake();
        store.onBroken = (error) => this.fail(error);
    }
}
