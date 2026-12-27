import { IDownloadStore } from './stores/download-store.interface';
import { Transfer } from './transfer.class';

/** What has to be known of a file to save it */
export interface ISavedAs {
    name: string;
    size: number;
    type: string;
}

/** Opens where the parts are saved. Nothing: there is no space for two copies, and the user has to choose */
export type OpenStore = (file: ISavedAs) => Promise<IDownloadStore | undefined>;

/** Something that ends as a file in the device: one of Vitral, or many of them in a ZIP */
export abstract class StoredTransfer extends Transfer {
    public readonly kind = 'download';

    protected store?: IDownloadStore;
    /** It could be paused and started again meanwhile */
    private opening?: Promise<IDownloadStore | undefined>;
    private cancelled = false;

    /** The one of Vitral, or what the rest know it by */
    public abstract readonly key: string;
    /** How many times something is written */
    public abstract readonly pieces: number;

    /** Where it is saved */
    public get target() {
        return this.store?.id;
    }

    public override get copy() {
        return !!this.store?.copy;
    }

    /** The user has chosen: straight to its place, without the copy */
    public async saveIn(store: IDownloadStore) {
        this.restart();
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

    public override fail(error: unknown) {
        // This device got full: maybe it fits without the copy
        if (this.store?.copy && (error as Error)?.name === 'QuotaExceededError') {
            this.pause();
            void this.store.discard();
            this.store = undefined;
            this.restart();
            this.show('choosing');
            return;
        }

        super.fail(error);

        // What left cannot be asked for again: it would start from the beginning
        if (this.store?.broken) {
            this.store = undefined;
            this.restart();
        }
    }

    protected async prepare() {
        await this.renew();

        if (this.store) {
            return;
        }

        const { signal } = this;
        this.opening ??= this.openOnce().finally(() => (this.opening = undefined));
        const store = await this.opening;

        if (store) {
            this.store = store;
            this.follow(store);
        } else if (!signal.aborted) {
            this.show('choosing');
        }
    }

    protected finish() {
        return this.store!.finish();
    }

    protected async discard() {
        this.cancelled = true;
        await this.store?.discard();
    }

    protected abstract open(): Promise<IDownloadStore | undefined>;

    /** Nothing of what was written is there anymore */
    protected restart() {
        this.done.clear();
    }

    private async openOnce() {
        const store = await this.open();

        if (this.cancelled) {
            await store?.discard();

            return undefined;
        }

        return store;
    }

    private follow(store: IDownloadStore) {
        store.onRoom = () => this.queue.wake();
        store.onBroken = (error) => this.fail(error);
    }
}
