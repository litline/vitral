import { Download, VitralFile } from '../../package';

import { partCount, partLength } from '../protocol/parts.function';

import { IConnection, IPartRequest } from './connection.interface';
import { PartQueue } from './part-queue.class';
import { patient } from './patient.function';
import { OpenStore, StoredTransfer } from './stored-transfer.class';
import { IDownloadStore } from './stores/download-store.interface';

/** What another visit left halfway */
export interface ISavedDownload {
    id: string;
    partSize: number;
    done: number[];
    /** Opens what was saved. It fails when it is not there anymore */
    open(): Promise<IDownloadStore>;
    remove(): Promise<void>;
}

export class DownloadTransfer extends StoredTransfer {
    public readonly key: string;
    public readonly name: string;
    public readonly size: number;

    constructor(
        public readonly file: VitralFile,
        private readonly download: (id: string) => Promise<Download>,
        private readonly openStore: OpenStore,
        queue: PartQueue,
        onChange: (status: boolean) => void,
        private saved?: ISavedDownload,
    ) {
        super(queue, onChange);
        this.key = file.id;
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

    public get pieces() {
        return partCount(this.size, this.partSize);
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

    protected override async discard() {
        await super.discard();
        await this.forgetSaved();
    }

    protected async open() {
        return (await this.openSaved()) ?? (await this.openStore(this.file));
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
}
