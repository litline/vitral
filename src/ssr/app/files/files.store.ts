import { computed, effect, inject, Injectable, signal, untracked } from '@angular/core';

import { FilePage, FilesQuery, FilesUpdate, Upload, VitralFile } from '@package';

import { UploadTransfer } from '../../../transfer/browser/upload-transfer.class';

import { CommonTokens } from '@common/common.tokens';
import { onceRendered } from '@common/functions/once-rendered.function';
import { SessionStore } from '@common/stores/session.store';

import { LibraryStore } from '../library/library.store';
import { TransfersStore } from '../transfers/transfers.store';

export type Place = Pick<FilesQuery, 'folder' | 'in'>;
export type FileChanges = Omit<FilesUpdate, 'ids'>;

/** The most that the API takes in one request */
const BATCH = 1000;
const PAGE = 100;
const MAX_PAGE = 200;
/** Hundreds of small files can finish almost at once */
const SOON = 300;
const RETRY = 5000;

/** Files of the place that is on the screen */
@Injectable({ providedIn: 'root' })
export class FilesStore {
    private readonly api = inject(CommonTokens.API);
    private readonly library = inject(LibraryStore);
    private readonly session = inject(SessionStore);
    private readonly transfers = inject(TransfersStore);

    private readonly loaded = signal<VitralFile[]>([]);
    private readonly next = signal<string | undefined>(undefined);
    private readonly left = signal<Upload[]>([]);
    private readonly notThere = signal(false);
    private readonly first = onceRendered('FILES', async (place: Place) => {
        const [page, uploads] = await Promise.all([this.ask(place), this.api.uploads.list()]);

        return { page, uploads };
    });

    private place: Place = {};
    private soon?: ReturnType<typeof setTimeout>;
    /** What the user wrote of uploads that the API does not know yet */
    private waiting: { transfers: UploadTransfer[]; changes: FileChanges }[] = [];

    public readonly files = this.loaded.asReadonly();
    public readonly more = computed(() => !!this.next());
    /** The folder has been deleted, or it never was */
    public readonly missing = this.notThere.asReadonly();
    /** Uploads that another visit left halfway. The browser needs the file again to go on */
    public readonly unfinished = computed(() => {
        this.transfers.items();
        const here = this.transfers.uploadIds();

        return this.left().filter(({ id }) => !here.includes(id));
    });

    constructor() {
        this.transfers.uploaded.subscribe((file) => {
            this.left.update((uploads) => uploads.filter(({ id }) => id !== file.id));
            this.reloadSoon();
        });

        // An upload has an id when its turn arrives
        effect(() => {
            this.transfers.items();
            untracked(() => this.sendChanges());
        });
    }

    public async open(place: Place) {
        this.place = place;

        const [{ page, uploads }] = await Promise.all([this.first(place), this.library.load()]);

        this.left.set(uploads);
        this.show(place, page);
    }

    /** What is on the screen, after something changed */
    public async reload() {
        const { place } = this;
        const limit = Math.min(MAX_PAGE, Math.max(PAGE, this.loaded().length));
        const [page] = await Promise.all([
            this.ask({ ...place, limit }),
            this.library.refresh(),
            this.session.refresh(),
        ]);

        this.show(place, page);
    }

    public async loadMore() {
        const { place } = this;

        this.show(place, await this.ask({ ...place, after: this.next() }), this.loaded());
    }

    public async update(files: VitralFile[], changes: FileChanges) {
        await this.inBatches(files, (ids) => this.api.files.update({ ids, ...changes }));
    }

    /** What the user wrote while they are uploading. It is sent as soon as it can */
    public prepare(transfers: UploadTransfer[], changes: FileChanges) {
        this.waiting.push({ transfers, changes });
        this.sendChanges();
    }

    public async trash(files: VitralFile[]) {
        await this.inBatches(files, (ids) => this.api.trash.add(ids));
    }

    public async restore(files: VitralFile[]) {
        await this.inBatches(files, (ids) => this.api.trash.restore(ids));
    }

    /** For ever */
    public async delete({ id }: VitralFile) {
        await this.api.files.delete(id);
        await this.reload();
    }

    public async emptyTrash() {
        await this.api.trash.empty();
        await this.reload();
    }

    public async cancelUpload(id: string) {
        await this.api.uploads.cancel(id);
        this.left.update((uploads) => uploads.filter((upload) => upload.id !== id));
        await this.session.refresh();
    }

    private async inBatches(files: VitralFile[], work: (ids: string[]) => Promise<void>) {
        const ids = files.map(({ id }) => id);

        try {
            for (let index = 0; index < ids.length; index += BATCH) {
                await work(ids.slice(index, index + BATCH));
            }
        } finally {
            // Also when only some could change
            await this.reload();
        }
    }

    private sendChanges() {
        const { waiting } = this;
        this.waiting = [];

        for (const { transfers, changes } of waiting) {
            const ready = transfers.filter(({ uploadId }) => uploadId);
            const left = transfers.filter(({ uploadId }) => !uploadId);

            if (left.length) {
                this.waiting.push({ transfers: left, changes });
            }

            if (ready.length) {
                void this.send(ready, changes);
            }
        }
    }

    private async send(transfers: UploadTransfer[], changes: FileChanges) {
        const ids = transfers.map(({ uploadId }) => uploadId!);

        try {
            for (let index = 0; index < ids.length; index += BATCH) {
                await this.api.files.update({ ids: ids.slice(index, index + BATCH), ...changes });
            }

            this.reloadSoon();
        } catch (error) {
            const { status = 0 } = error as { status?: number };

            // The rest have no solution: for example, it was cancelled meanwhile
            if (status === 0 || status >= 500) {
                setTimeout(() => void this.send(transfers, changes), RETRY);
            }
        }
    }

    private reloadSoon() {
        this.soon ??= setTimeout(() => {
            this.soon = undefined;
            // The next change tries again
            this.reload().catch(() => {});
        }, SOON);
    }

    private async ask(query: FilesQuery): Promise<FilePage | undefined> {
        try {
            return await this.api.files.list(query);
        } catch (error) {
            if ((error as { status?: number }).status === 404) {
                return undefined;
            }

            throw error;
        }
    }

    private show(place: Place, page: FilePage | undefined, before: VitralFile[] = []) {
        // The user went to another place meanwhile
        if (place !== this.place) {
            return;
        }

        const known = new Set(before.map(({ id }) => id));

        this.loaded.set([...before, ...(page?.data ?? []).filter(({ id }) => !known.has(id))]);
        this.next.set(page?.next);
        this.notThere.set(!page);
    }
}
