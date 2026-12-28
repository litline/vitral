import { computed, effect, inject, Injectable, signal, untracked } from '@angular/core';

import { FilePage, FilesQuery, FilesUpdate, Library, Tag, Upload, VitralFile } from '@package';

import { factsOf, fileKey } from '../../../transfer/browser/picker/file-key.function';
import { IPickedFile } from '../../../transfer/browser/picker/picked-file.interface';
import { IUploadPlan, UploadTransfer } from '../../../transfer/browser/upload-transfer.class';
import { IUploadRecord } from '../../../transfer/browser/memory/memory-record.type';

import { CommonTokens } from '@common/common.tokens';
import { inLanes } from '@common/functions/in-lanes.function';
import { onceRendered } from '@common/functions/once-rendered.function';
import { FeedbackService } from '@common/services/feedback.service';
import { SessionStore } from '@common/stores/session.store';

import { LibraryStore } from '../library/library.store';
import { TransfersStore } from '../transfers/transfers.store';
import { uploadKey } from '../transfers/upload-key.function';

import { FileList, MOST, Place } from './file-list.class';
import { FileSelection } from './file-selection.class';

export type FileChanges = Omit<FilesUpdate, 'ids'>;

/** Everything that a place needs to be seen */
export interface IArrival {
    place: Place;
    /** The one that is open */
    file?: string;
    page?: FilePage;
    uploads: Upload[];
    library: { tags: Tag[]; library: Library };
}

/** The most that the API takes in one request */
const BATCH = 1000;
/** Hundreds of small files can finish almost at once */
const SOON = 300;
const NOT_SO_SOON = 2000;
const MANY = 10;
const RETRY = 5000;

/** Nobody has changed its name yet */
const draftKey = ({ path, name, size, modifiedAt }: VitralFile) =>
    fileKey({ path, name, size, modifiedAt: modifiedAt ? Date.parse(modifiedAt) : NaN });

/** Files of the place that is on the screen */
@Injectable({ providedIn: 'root' })
export class FilesStore {
    private readonly api = inject(CommonTokens.API);
    private readonly feedback = inject(FeedbackService);
    private readonly library = inject(LibraryStore);
    private readonly session = inject(SessionStore);
    private readonly transfers = inject(TransfersStore);

    private readonly left = signal<Upload[]>([]);
    private readonly first = onceRendered('FILES', async (place: Place, file?: string) => {
        const [page, uploads] = await Promise.all([
            this.ask({ ...place, ...(file && { around: file }) }),
            this.api.uploads.list(),
        ]);

        return { page, uploads };
    });

    private soon?: ReturnType<typeof setTimeout>;
    /** Something changed after asking */
    private missed = false;
    /** Uploads with something decided. If the API knew them before, it has to be told */
    private planned: UploadTransfer[] = [];

    public readonly list = new FileList(
        (query) => this.ask(query),
        () => this.reloadSoon(),
    );
    public readonly selection = new FileSelection(this.list);
    /** Uploads that this browser does not know */
    private readonly foreign = computed(() => {
        // They would be asked for a moment, and then not
        if (this.transfers.recalling()) {
            return [];
        }

        this.transfers.items();
        const here = this.transfers.uploadIds();
        const remembered = new Set(this.transfers.unfinished().flatMap(({ entries }) => entries.map(fileKey)));

        return this.left().filter((upload) => !here.includes(upload.id) && !remembered.has(uploadKey(upload)));
    });
    /** Another visit left them halfway: they need the file again to go on */
    public readonly unfinished = computed(() => this.foreign().filter(({ moving }) => !moving));
    /** They are going up from another device, or from another window: there is nothing to do here */
    public readonly elsewhere = computed(() => this.foreign().filter(({ moving }) => moving));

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

    /** Only asks. What is on the screen does not change until the user is in the other place */
    public async bring(place: Place, file?: string): Promise<IArrival> {
        const [found, library] = await Promise.all([this.first(place, file), this.library.bring()]);

        return { place, file, library, ...found };
    }

    public enter({ place, file, page, uploads, library }: IArrival) {
        this.library.show(library);
        this.left.set(uploads);
        this.list.enter(place, page, file);
        this.selection.clear();
    }

    /** For the screens without files */
    public async loadUnfinished() {
        this.left.set(await this.api.uploads.list());
    }

    /** What is on the screen, after something changed */
    public async reload() {
        await Promise.all([this.list.reload(), this.library.refresh(), this.session.refresh()]);
    }

    public async update(groups: { files: VitralFile[]; changes: FileChanges }[]) {
        try {
            for (const { files, changes } of groups) {
                await this.inBatches(files, (ids) => this.api.files.update({ ids, ...changes }));
                this.selection.drop(files);
            }
        } finally {
            // Also when only some could change
            await this.reload();
        }
    }

    /** What the user decided while they are uploading. It goes with them, or as soon as it can */
    public prepare(transfers: UploadTransfer[], plan: IUploadPlan) {
        this.transfers.plan(transfers, plan);
        this.planned.push(...transfers);
        this.sendChanges();
    }

    /** The ones that arrived in another moment, and nobody has prepared yet. Without them, they can still be prepared apart */
    public async draftsOf(files: IPickedFile[]): Promise<VitralFile[]> {
        const wanted = new Set(files.map((file) => fileKey(factsOf(file))));
        const drafts: VitralFile[] = [];

        try {
            for (let after: string | undefined, more = wanted.size > 0; more; more = !!after) {
                const { data, next } = await this.api.files.list({ in: 'drafts', limit: MOST, after });

                drafts.push(...data.filter((file) => wanted.has(draftKey(file))));
                after = next;
            }
        } catch {
            return [];
        }

        return drafts;
    }

    public async trash(files: VitralFile[]) {
        await this.leave(files, (ids) => this.api.trash.add(ids));
    }

    public async restore(files: VitralFile[]) {
        await this.leave(files, (ids) => this.api.trash.restore(ids));
    }

    /** For ever: the file no longer says where it was made */
    public async removeLocation({ id }: VitralFile) {
        await this.api.files.removeLocation(id);
        await this.reload();
    }

    /** For ever */
    public async delete(file: VitralFile) {
        await this.api.files.delete(file.id);
        this.selection.drop([file]);
        await this.reload();
    }

    public async emptyTrash() {
        await this.api.trash.empty();
        this.selection.clear();
        await this.reload();
    }

    public async cancelUpload(id: string) {
        await this.api.uploads.cancel(id);
        this.left.update((uploads) => uploads.filter((upload) => upload.id !== id));
        await this.session.refresh();
    }

    /** With the files that are given, or with what the browser remembers. Returns how many are not there anymore */
    public goOn(record: IUploadRecord, given?: IPickedFile[]) {
        return this.transfers.goOn(record, given, new Set(this.library.tags().map(({ id }) => id)));
    }

    public async discard(record: IUploadRecord) {
        await this.transfers.discard(record, this.left());
        await this.session.refresh();
        this.left.set(await this.api.uploads.list());
    }

    /** They will not be in this place anymore */
    private async leave(files: VitralFile[], work: (ids: string[]) => Promise<void>) {
        try {
            await this.inBatches(files, work);
            this.selection.drop(files);
        } finally {
            // Also when only some could go
            await this.reload();
        }
    }

    private async inBatches(files: VitralFile[], work: (ids: string[]) => Promise<void>) {
        const ids = files.map(({ id }) => id);

        for (let index = 0; index < ids.length; index += BATCH) {
            await work(ids.slice(index, index + BATCH));
        }
    }

    private sendChanges() {
        const late = new Map<IUploadPlan, UploadTransfer[]>();

        for (const transfer of this.planned) {
            if (transfer.late && transfer.plan) {
                const same = late.get(transfer.plan);

                if (same) {
                    same.push(transfer);
                } else {
                    late.set(transfer.plan, [transfer]);
                }

                transfer.sent();
            }
        }

        // The API knows the plan of the others when it knows them
        this.planned = this.planned.filter(({ uploadId }) => !uploadId);
        // A folder with many others inside has a plan for each one
        void inLanes([...late], ([{ tagIds, ...changes }, transfers]) =>
            this.send(transfers, { ...changes, addTags: tagIds, removeTags: [] }),
        );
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

            // It was cancelled meanwhile: there is nothing to tell
            if (status === 404) {
                return;
            }

            // What was sent has no solution, and without this they would be left to prepare in silence
            if (status === 400) {
                this.feedback.refuse('files.notPrepared', { count: transfers.length });
                return;
            }

            setTimeout(() => void this.send(transfers, changes), RETRY);
        }
    }

    private reloadSoon() {
        const wait = this.transfers.items().length > MANY ? NOT_SO_SOON : SOON;

        this.missed = true;
        // One after another: with thousands of files on the screen, an old answer could arrive the last one
        this.soon ??= setTimeout(async () => {
            this.missed = false;
            // The next change tries again
            await this.reload().catch(() => {});
            this.soon = undefined;

            if (this.missed) {
                this.reloadSoon();
            }
        }, wait);
    }

    private async ask(query: FilesQuery): Promise<FilePage | undefined> {
        // Nothing was written yet
        if (query.search === '') {
            return { data: [] };
        }

        try {
            return await this.api.files.list(query);
        } catch (error) {
            if ((error as { status?: number }).status === 404) {
                return undefined;
            }

            throw error;
        }
    }
}
