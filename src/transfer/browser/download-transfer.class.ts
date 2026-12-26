import { Download, VitralFile } from '../../package';

import { partLength } from '../protocol/parts.function';

import { IConnection, IPartRequest } from './connection.interface';
import { PartQueue } from './part-queue.class';
import { patient } from './patient.function';
import { IDownloadStore } from './stores/download-store.interface';
import { Transfer } from './transfer.class';

/** Opens where the parts are saved. Nothing: there is no space for two copies, and the user has to choose */
export type OpenStore = (file: VitralFile) => Promise<IDownloadStore | undefined>;

export class DownloadTransfer extends Transfer {
    public readonly kind = 'download';
    public readonly name: string;
    public readonly size: number;

    private store?: IDownloadStore;

    constructor(
        private readonly file: VitralFile,
        private readonly download: (id: string) => Promise<Download>,
        private readonly openStore: OpenStore,
        queue: PartQueue,
        onChange: (status: boolean) => void,
    ) {
        super(queue, onChange);
        this.name = file.name;
        this.size = file.size;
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
        const { token, partSize } = await patient(() => this.download(this.file.id), this.signal);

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
        const store = await this.openStore(this.file);

        if (signal.aborted) {
            await store?.discard();
            return;
        }

        if (store) {
            this.store = store;
            this.follow(store);
        } else {
            this.show('choosing');
        }
    }

    protected override allowed(part: number) {
        return this.store!.accepts?.(part) ?? true;
    }

    protected async move(connection: IConnection, request: IPartRequest) {
        const { store } = this;
        const data = await connection.get(request, partLength(this.size, this.partSize, request.part));

        await store!.write(request.part, request.part * this.partSize, data);
    }

    protected finish() {
        return this.store!.finish();
    }

    protected async discard() {
        await this.store?.discard();
    }

    private follow(store: IDownloadStore) {
        store.onRoom = () => this.queue.wake();
        store.onBroken = (error) => this.fail(error);
    }
}
