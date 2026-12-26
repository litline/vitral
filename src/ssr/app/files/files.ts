import { Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { Router, RouterLink } from '@angular/router';

import { TranslocoPipe } from '@jsverse/transloco';

import { LcAlert } from '@xutyxd/lucernario/alert';
import { LcButton, LcIconButton } from '@xutyxd/lucernario/button';
import { LC_CARD } from '@xutyxd/lucernario/card';
import { LcDialog } from '@xutyxd/lucernario/dialog';
import { LcDroppedFile, LcDropTarget } from '@xutyxd/lucernario/dropzone';
import { LcFolder } from '@xutyxd/lucernario/folder';
import { LcIcon } from '@xutyxd/lucernario/icon';
import { LcMeter } from '@xutyxd/lucernario/meter';

import { Folder, VitralFile } from '@package';

import { usersOfFolder, withSubfolders } from '../../../rules/named-folders.function';
import { IUploadRecord } from '../../../transfer/browser/memory/memory-record.type';
import { canRemember, droppedHandles, folderOf, pick, withoutRubbish } from '../../../transfer/browser/picker/pick.function';
import { IPicked, IPickedFile, Remembered } from '../../../transfer/browser/picker/picked-file.interface';

import { BytesPipe } from '@common/pipes/bytes.pipe';
import { FeedbackService } from '@common/services/feedback.service';
import { SessionStore } from '@common/stores/session.store';

import { FolderDialog, IFolderDialogData } from '../library/components/folder-dialog/folder-dialog';
import { errorKey } from '../library/functions/error-key.function';
import { plain } from '../library/functions/plain.function';
import { LibraryStore } from '../library/library.store';
import { TransferList } from '../transfers/components/transfer-list/transfer-list';
import { TransfersStore } from '../transfers/transfers.store';

import { FileDetails } from './components/file-details/file-details';
import { FileDialog, IFileDialogData } from './components/file-dialog/file-dialog';
import { FileTable } from './components/file-table/file-table';
import { SearchBox } from './components/search-box/search-box';
import { FilesStore, Place } from './files.store';

/** The root, a folder, what is not prepared yet and the trash: the same screen with other files */
@Component({
    selector: 'app-files',
    imports: [
        ...LC_CARD,
        BytesPipe,
        FileTable,
        LcAlert,
        LcButton,
        LcDropTarget,
        LcFolder,
        LcIcon,
        LcIconButton,
        LcMeter,
        RouterLink,
        SearchBox,
        TransferList,
        TranslocoPipe,
    ],
    templateUrl: './files.html',
    styleUrl: './files.scss',
})
export class Files {
    /** Of the folder, in the address */
    public readonly id = input<string>();
    public readonly place = input<Place['in'] | 'search'>();
    /** What is looked for */
    public readonly q = input<string>();

    private readonly dialog = inject(LcDialog);
    private readonly feedback = inject(FeedbackService);
    private readonly router = inject(Router);

    protected readonly library = inject(LibraryStore);
    protected readonly session = inject(SessionStore);
    protected readonly store = inject(FilesStore);
    protected readonly transfers = inject(TransfersStore);
    protected readonly loading = signal(false);
    protected readonly icons: Record<string, string> = {
        root: 'cloud_upload',
        search: 'search_off',
        nothing: 'search',
    };

    protected readonly folder = computed(() => this.library.folder(this.id()));
    /** `root`, `folder`, `drafts`, `trash` or `search`: which texts to show */
    protected readonly kind = computed(() => {
        const place = this.place();

        if (this.id()) {
            return 'folder';
        }

        return place === 'drafts' || place === 'trash' || place === 'search' ? place : 'root';
    });
    protected readonly above = computed(() => {
        const folder = this.folder();

        return folder ? this.library.path(folder).slice(0, -1) : [];
    });
    protected readonly children = computed(() => {
        const words = plain(this.q() ?? '').split(/\s+/);

        if (this.kind() === 'search') {
            return words[0]
                ? this.library.folders().filter(({ name }) => words.every((word) => plain(name).includes(word)))
                : [];
        }

        return this.kind() === 'root' || this.folder() ? this.library.children(this.id() ?? null) : [];
    });
    /** Files that were chosen, and are already in Vitral */
    protected readonly repeated = signal<IPicked | undefined>(undefined);
    /** Looking at what was chosen: a folder can have thousands of files */
    protected readonly checking = signal(false);
    /** The browser is asking for permission: doing it twice would upload it twice */
    protected readonly resuming = signal(false);

    /** What was dropped, for the browser to remember it. It arrives before its files */
    private dropped: Promise<FileSystemHandle[]> = Promise.resolve([]);
    /** What another visit left, while the user chooses its files */
    protected continued?: IUploadRecord;

    constructor() {
        // The window of the app does not tell the page what is dropped: it does it itself
        effect(() => {
            const { given } = this.transfers;
            const picked = given();

            if (picked) {
                given.set(undefined);
                untracked(() => {
                    // Whoever shared it may not let read it, and without this nothing would happen
                    if (picked.files.length) {
                        void this.offer(picked);
                    } else {
                        this.feedback.refuse('files.unreadable');
                    }
                });
            }
        });
    }

    /** Only now the browser gives them */
    protected remember({ dataTransfer }: DragEvent) {
        this.dropped = dataTransfer ? droppedHandles(dataTransfer) : Promise.resolve([]);
        this.dropped.catch(() => {});
    }

    protected async drop(files: LcDroppedFile[]) {
        await this.offer({
            files: files.map(({ file, path }) => ({ file, path: folderOf(path) })),
            handles: await this.dropped.catch(() => []),
        });
    }

    /** With the window of the browser that can be remembered or, where there is none, with the usual one */
    protected async pick(folder: boolean, input: HTMLInputElement) {
        const app = this.transfers.app;

        if (!app && !canRemember(folder)) {
            input.click();
            return;
        }

        this.checking.set(true);
        await this.feedback.attempt(async () => {
            const picked = await (app ? (await app).pick(folder) : pick(folder));

            if (picked) {
                await this.offer(picked);
            } else {
                this.continued = undefined;
            }
        });
        this.checking.set(false);
    }

    protected async choose({ target }: Event) {
        const input = target as HTMLInputElement;
        const files = [...(input.files ?? [])].map((file) => ({ file, path: folderOf(file.webkitRelativePath ?? '') }));

        // Choosing the same one again is also a change
        input.value = '';
        await this.offer({ files, handles: [] });
    }

    /** Goes on with what another visit left */
    protected async goOn(record: IUploadRecord, files: HTMLInputElement, folder: HTMLInputElement) {
        if (record.handles.length) {
            await this.resume(record);
        } else {
            const inFolder = record.entries.some(({ path }) => path);

            this.continued = record;
            await this.pick(inFolder, inFolder ? folder : files);
        }
    }

    protected discard(record: IUploadRecord) {
        return this.feedback.attempt(() => this.store.discard(record));
    }

    protected uploadAgain() {
        const { files, handles } = this.repeated()!;

        this.repeated.set(undefined);
        this.upload(files, handles);
    }

    protected show(file: VitralFile) {
        // What is left to prepare has nothing else to see
        if (!file.ready) {
            this.edit([file]);
            return;
        }

        this.dialog.open<'edit'>(FileDetails, { data: file }).closed.subscribe((next) => {
            if (next) {
                this.edit([this.store.files().find(({ id }) => id === file.id) ?? file]);
            }
        });
    }

    protected edit(files: VitralFile[]) {
        this.dialog.open(FileDialog, { data: { files } satisfies IFileDialogData });
    }

    protected async trash(files: VitralFile[]) {
        const moved = await this.feedback.attempt(() => this.store.trash(files));

        if (moved) {
            const name = files[0].name;
            const key = files.length === 1 ? 'trash.movedOne' : 'trash.movedMany';

            this.feedback.done(key, { name, count: files.length }, () => void this.restore(files));
        }
    }

    protected restore(files: VitralFile[]) {
        return this.feedback.attempt(() => this.store.restore(files));
    }

    protected async delete(file: VitralFile) {
        if (await this.feedback.confirm('trash.delete', { name: file.name })) {
            await this.feedback.attempt(() => this.store.delete(file));
        }
    }

    protected async empty() {
        if (await this.feedback.confirm('trash.empty')) {
            await this.feedback.attempt(() => this.store.emptyTrash());
        }
    }

    protected openFolder(data: IFolderDialogData) {
        this.dialog.open<string>(FolderDialog, { data }).closed.subscribe((id) => {
            // The rule may have changed what it has
            if (id && id === this.id()) {
                void this.feedback.attempt(() => this.store.reload());
            } else if (id) {
                void this.router.navigate(['/folders', id]);
            }
        });
    }

    protected async deleteFolder(folder: Folder) {
        const folders = this.library.folders();
        const users = usersOfFolder(folder.id, folders);

        if (users.length) {
            this.feedback.refuse('folders.inUse', { names: users.map(({ name }) => name).join(', ') });
            return;
        }

        const inside = withSubfolders(folder.id, folders).size - 1;
        const accepted = await this.feedback.confirm(inside ? 'folders.deleteAll' : 'folders.delete', {
            name: folder.name,
            count: inside,
        });

        if (accepted && (await this.feedback.attempt(() => this.library.deleteFolder(folder.id), errorKey))) {
            await this.router.navigate(folder.parentId ? ['/folders', folder.parentId] : ['/']);
        }
    }

    protected cancelUpload(id: string) {
        return this.feedback.attempt(() => this.store.cancelUpload(id));
    }

    protected async more() {
        this.loading.set(true);
        await this.feedback.attempt(() => this.store.loadMore());
        this.loading.set(false);
    }

    private async offer({ files, handles }: IPicked) {
        const { continued } = this;
        const wanted = withoutRubbish(files);

        this.continued = undefined;

        if (continued) {
            await this.resume(continued, wanted);
            return;
        }

        this.repeated.set(undefined);
        this.checking.set(true);
        const { fresh, known } = await this.transfers.divide(this.transfers.withoutRunning(wanted));
        this.checking.set(false);

        if (known.length) {
            this.repeated.set({ files: known, handles });
        }

        this.upload(fresh, handles);
    }

    private async resume(record: IUploadRecord, files?: IPickedFile[]) {
        if (this.resuming()) {
            return;
        }

        this.resuming.set(true);
        await this.feedback.attempt(
            async () => {
                const missing = await this.store.goOn(record, files);

                if (missing) {
                    this.feedback.refuse('files.halfway.missing', { count: missing });
                }
            },
            (error) => ((error as Error).name === 'NotAllowedError' ? 'files.halfway.denied' : 'error'),
        );
        this.resuming.set(false);
    }

    /** They are uploaded while the user prepares them */
    private upload(files: IPickedFile[], handles: Remembered[]) {
        if (!files.length) {
            return;
        }

        const transfers = this.transfers.upload(files, handles);
        const folder = this.folder();
        const data: IFileDialogData = { transfers, folder, tagIds: folder ? this.library.tagsFor(folder) : [] };

        this.dialog.open(FileDialog, { data }).closed.subscribe(() => {
            // Whoever leaves it for later has already said what it wants for all of them
            this.transfers.decide(transfers, !!this.session.me()?.removeLocation);
        });
    }
}
