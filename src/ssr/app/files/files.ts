import { Location } from '@angular/common';
import {
    afterRenderEffect,
    Component,
    computed,
    DestroyRef,
    effect,
    ElementRef,
    inject,
    input,
    linkedSignal,
    untracked,
    viewChild,
} from '@angular/core';
import { Router, RouterLink } from '@angular/router';

import { TranslocoPipe } from '@jsverse/transloco';

import { LlButton, LlIconButton } from '@litline/design/button';
import { LlDialog } from '@litline/design/dialog';
import { LlFolder } from '@litline/design/folder';
import { LlIcon } from '@litline/design/icon';

import { Folder, VitralFile } from '@package';

import { usersOfFolder, withSubfolders } from '../../../rules/named-folders.function';

import { FeedbackService } from '@common/services/feedback.service';
import { SessionStore } from '@common/stores/session.store';

import { FolderDialog, IFolderDialogData } from '../library/components/folder-dialog/folder-dialog';
import { errorKey } from '../library/functions/error-key.function';
import { plain } from '../library/functions/plain.function';
import { LibraryStore } from '../library/library.store';
import { IShareDialogData, ShareDialog } from '../shares/components/share-dialog/share-dialog';

import { FileDetails } from './components/file-details/file-details';
import { FileDialog, IFileDialogData } from './components/file-dialog/file-dialog';
import { FileTable } from './components/file-table/file-table';
import { Place } from './file-list.class';
import { FilesStore, IArrival } from './files.store';
import { keepRows } from './functions/keep-rows.function';
import { UploadsService } from './uploads.service';

/** The root, a folder, what is not prepared yet and the trash: the same screen with other files */
@Component({
    selector: 'app-files',
    imports: [
        FileDetails,
        FileTable,
        LlButton,
        LlFolder,
        LlIcon,
        LlIconButton,
        RouterLink,
        TranslocoPipe,
    ],
    templateUrl: './files.html',
    styleUrl: './files.scss',
    host: { '(keydown)': 'press($event)' },
})
export class Files {
    /** Of the folder, in the address */
    public readonly id = input<string>();
    public readonly place = input<Place['in'] | 'search'>();
    /** What is looked for */
    public readonly q = input<string>();
    /** What the route has brought */
    public readonly arrival = input<IArrival>();
    /** The one that is open */
    public readonly file = input<string>();

    private readonly dialog = inject(LlDialog);
    private readonly feedback = inject(FeedbackService);
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    private readonly table = viewChild(FileTable);
    private readonly location = inject(Location);
    private readonly router = inject(Router);

    protected readonly library = inject(LibraryStore);
    protected readonly session = inject(SessionStore);
    protected readonly store = inject(FilesStore);
    protected readonly uploads = inject(UploadsService);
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
    /** Going back closes the one that is open */
    private entered = false;

    /** Chosen to see what it is. The address has it, so going back closes it */
    protected readonly opened = linkedSignal(() => this.file());
    protected readonly shown = computed(() => {
        const file = this.kind() === 'trash' ? undefined : this.store.list.find(this.opened());

        return file?.ready ? file : undefined;
    });
    /** Whether there is something before and after it in the list. They may not have arrived yet */
    protected readonly around = computed(() => {
        const index = this.store.list.indexOf(this.shown()?.id);
        const any = (other: number, end: number, step: number) => {
            for (let one = other; one !== end; one += step) {
                if (this.store.list.at(one)?.ready !== false) {
                    return true;
                }
            }

            return false;
        };

        return {
            previous: index !== undefined && any(index - 1, -1, -1),
            next: index !== undefined && any(index + 1, this.store.list.total(), 1),
        };
    });

    private rowsStay?: () => void;
    /** The one of the address has already been looked for in the list */
    private arrived = false;

    constructor() {
        // It is before the first thing that is seen here
        effect(() => {
            const arrival = this.arrival();

            if (arrival) {
                untracked(() => this.store.enter(arrival));
            }
        });
        effect(() => (this.store.list.opened = this.opened()));
        // The signals have changed, and the page has not yet
        effect(() => {
            this.store.list.files();
            this.library.folders();
            this.rowsStay = keepRows(this.host);
        });
        afterRenderEffect(() => {
            this.store.list.files();
            this.library.folders();
            this.rowsStay?.();
            this.rowsStay = undefined;
        });
        // The one of the address may be thousands of files below. The layout goes to the top when the navigation ends, in a phase before this one
        afterRenderEffect(() => {
            const arriving = !!this.router.currentNavigation();
            const index = untracked(() => this.store.list.indexOf(this.shown()?.id));

            if (this.arrived || index === undefined) {
                return;
            }

            this.table()?.reveal(index);
            this.arrived = !arriving;
        });
        effect(() => this.uploads.folder.set(this.folder()));
        inject(DestroyRef).onDestroy(() => {
            this.uploads.folder.set(undefined);
            this.store.list.opened = undefined;
        });
    }

    protected show(file: VitralFile) {
        // What is left to prepare has nothing else to see
        if (file.ready) {
            this.open(file);
        } else {
            this.edit([file]);
        }
    }

    protected hide() {
        const id = this.opened();

        this.opened.set(undefined);

        if (this.entered) {
            this.location.back();
        } else {
            this.go(undefined, true);
        }

        this.entered = false;
        // Whoever uses the keyboard goes on from where it was
        this.host.querySelector<HTMLElement>(`[data-file="${id}"]`)?.focus({ preventScroll: true });
    }

    /** To the next one that has something to see, or to the one before */
    protected async move(step: 1 | -1) {
        const { list } = this.store;
        const from = this.shown()?.id;

        await this.feedback.attempt(async () => {
            let index = list.indexOf(from);

            while (index !== undefined && (index += step) >= 0 && index < list.total()) {
                const [file] = await list.between(index, index);

                // Another was opened, or it was closed, while it was arriving
                if (this.shown()?.id !== from) {
                    return;
                }

                if (file?.ready) {
                    this.open(file);
                    this.table()?.reveal(index);

                    return;
                }
            }
        });
    }

    /** With one open, the arrows go through the list */
    protected press(event: KeyboardEvent) {
        if (!this.shown() || (event.target as HTMLElement).matches('input, textarea, select')) {
            return;
        }

        if (event.key === 'Escape') {
            this.hide();
        } else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
            event.preventDefault();
            void this.move(event.key === 'ArrowUp' ? -1 : 1);
        }
    }

    protected edit(files: VitralFile[]) {
        this.dialog.open(FileDialog, { data: { files } satisfies IFileDialogData });
    }

    protected share(data: IShareDialogData) {
        this.dialog.open(ShareDialog, { data });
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

    private open({ id }: VitralFile) {
        const another = !!this.shown();

        this.arrived = true;
        this.entered ||= !another;
        this.opened.set(id);
        this.go(id, another);
    }

    private go(file: string | undefined, replaceUrl: boolean) {
        void this.router.navigate([], { queryParams: { file }, queryParamsHandling: 'merge', replaceUrl });
    }
}
