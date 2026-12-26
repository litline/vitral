import { Component, computed, inject, input, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';

import { TranslocoPipe } from '@jsverse/transloco';

import { LcButton, LcIconButton } from '@xutyxd/lucernario/button';
import { LC_CARD } from '@xutyxd/lucernario/card';
import { LcDialog } from '@xutyxd/lucernario/dialog';
import { LcDroppedFile, LcDropTarget } from '@xutyxd/lucernario/dropzone';
import { LcFolder } from '@xutyxd/lucernario/folder';
import { LcIcon } from '@xutyxd/lucernario/icon';
import { LcMeter } from '@xutyxd/lucernario/meter';

import { Folder, VitralFile } from '@package';

import { usersOfFolder, withSubfolders } from '../../../rules/named-folders.function';

import { BytesPipe } from '@common/pipes/bytes.pipe';
import { FeedbackService } from '@common/services/feedback.service';
import { SessionStore } from '@common/stores/session.store';

import { FolderDialog, IFolderDialogData } from '../library/components/folder-dialog/folder-dialog';
import { errorKey } from '../library/functions/error-key.function';
import { LibraryStore } from '../library/library.store';
import { TransferList } from '../transfers/components/transfer-list/transfer-list';
import { TransfersStore } from '../transfers/transfers.store';

import { FileDialog, IFileDialogData } from './components/file-dialog/file-dialog';
import { FileTable } from './components/file-table/file-table';
import { FilesStore, Place } from './files.store';

/** The root, a folder, what is not prepared yet and the trash: the same screen with other files */
@Component({
    selector: 'app-files',
    imports: [
        ...LC_CARD,
        BytesPipe,
        FileTable,
        LcButton,
        LcDropTarget,
        LcFolder,
        LcIcon,
        LcIconButton,
        LcMeter,
        RouterLink,
        TransferList,
        TranslocoPipe,
    ],
    templateUrl: './files.html',
    styleUrl: './files.scss',
})
export class Files {
    /** Of the folder, in the address */
    public readonly id = input<string>();
    public readonly place = input<Place['in']>();

    private readonly dialog = inject(LcDialog);
    private readonly feedback = inject(FeedbackService);
    private readonly router = inject(Router);

    protected readonly library = inject(LibraryStore);
    protected readonly session = inject(SessionStore);
    protected readonly store = inject(FilesStore);
    protected readonly transfers = inject(TransfersStore);
    protected readonly loading = signal(false);

    protected readonly folder = computed(() => this.library.folder(this.id()));
    /** `root`, `folder`, `drafts` or `trash`: which texts to show */
    protected readonly kind = computed(() => {
        const place = this.place();

        return this.id() ? 'folder' : place === 'drafts' || place === 'trash' ? place : 'root';
    });
    protected readonly above = computed(() => {
        const folder = this.folder();

        return folder ? this.library.path(folder).slice(0, -1) : [];
    });
    protected readonly children = computed(() =>
        this.kind() === 'root' || this.folder() ? this.library.children(this.id() ?? null) : [],
    );

    protected drop(files: LcDroppedFile[]) {
        this.upload(files.map(({ file }) => file));
    }

    protected choose({ target }: Event) {
        const input = target as HTMLInputElement;

        this.upload([...(input.files ?? [])]);
        // Choosing the same one again is also a change
        input.value = '';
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

    /** They are uploaded while the user prepares them */
    private upload(files: File[]) {
        if (!files.length) {
            return;
        }

        const transfers = this.transfers.upload(files);
        const folder = this.folder();
        const data: IFileDialogData = { transfers, tagIds: folder ? this.library.tagsFor(folder) : [] };

        this.dialog.open(FileDialog, { data });
    }
}
