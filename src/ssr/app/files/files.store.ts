import { computed, inject, Injectable, signal } from '@angular/core';

import { FilePage, Upload, VitralFile } from '@package';

import { CommonTokens } from '@common/common.tokens';
import { onceRendered } from '@common/functions/once-rendered.function';
import { SessionStore } from '@common/stores/session.store';

import { TransfersStore } from '../transfers/transfers.store';

/** Files of the user, the newest first */
@Injectable({ providedIn: 'root' })
export class FilesStore {
    private readonly api = inject(CommonTokens.API);
    private readonly transfers = inject(TransfersStore);
    private readonly loaded = signal<VitralFile[]>([]);
    private readonly next = signal<string | undefined>(undefined);
    private readonly left = signal<Upload[]>([]);
    private readonly first = onceRendered('FILES', async () => {
        const [page, uploads] = await Promise.all([this.api.files.list(), this.api.uploads.list()]);

        return { page, uploads };
    });

    public readonly files = this.loaded.asReadonly();
    public readonly more = computed(() => !!this.next());
    /** Uploads that another visit left halfway. The browser needs the file again to go on */
    public readonly unfinished = computed(() => {
        this.transfers.items();
        const here = this.transfers.uploadIds();

        return this.left().filter(({ id }) => !here.includes(id));
    });

    constructor() {
        const session = inject(SessionStore);

        this.transfers.uploaded.subscribe((file) => {
            this.loaded.update((files) => [file, ...files.filter(({ id }) => id !== file.id)]);
            this.left.update((uploads) => uploads.filter(({ id }) => id !== file.id));
            // It takes space
            void session.refresh();
        });
    }

    public async load() {
        const { page, uploads } = await this.first();

        this.show(page);
        this.left.set(uploads);
    }

    public async loadMore() {
        this.show(await this.api.files.list({ after: this.next() }), this.loaded());
    }

    public async delete({ id }: VitralFile) {
        await this.api.files.delete(id);
        this.loaded.update((files) => files.filter((file) => file.id !== id));
    }

    public async cancelUpload(id: string) {
        await this.api.uploads.cancel(id);
        this.left.update((uploads) => uploads.filter((upload) => upload.id !== id));
    }

    private show({ data, next }: FilePage, before: VitralFile[] = []) {
        const known = new Set(before.map(({ id }) => id));

        this.loaded.set([...before, ...data.filter(({ id }) => !known.has(id))]);
        this.next.set(next);
    }
}
