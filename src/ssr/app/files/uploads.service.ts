import { effect, inject, Injectable, signal, Type, untracked } from '@angular/core';

import { LlDialog } from '@litline/design/dialog';
import { LlDroppedFile } from '@litline/design/dropzone';

import { Folder, VitralFile } from '@package';

import { IUploadRecord } from '../../../transfer/browser/memory/memory-record.type';
import { canRemember, droppedHandles, folderOf, pick, withoutRubbish } from '../../../transfer/browser/picker/pick.function';
import { IPicked, IPickedFile, Remembered } from '../../../transfer/browser/picker/picked-file.interface';

import { FeedbackService } from '@common/services/feedback.service';
import { SessionStore } from '@common/stores/session.store';

import { LibraryStore } from '../library/library.store';
import { TransfersStore } from '../transfers/transfers.store';

import type { IFileDialogData } from './components/file-dialog/file-dialog';
import { FilesStore } from './files.store';

/** Everything that enters Vitral, from any screen: what is chosen, dropped, shared, or was left halfway */
@Injectable({ providedIn: 'root' })
export class UploadsService {
    private readonly dialog = inject(LlDialog);
    private readonly feedback = inject(FeedbackService);
    private readonly library = inject(LibraryStore);
    private readonly session = inject(SessionStore);
    private readonly store = inject(FilesStore);
    private readonly transfers = inject(TransfersStore);

    private readonly looking = signal(false);
    private readonly going = signal(false);
    private readonly known = signal<IPicked | undefined>(undefined);

    /** What was dropped, for the browser to remember it. It arrives before its files */
    private dropped: Promise<FileSystemHandle[]> = Promise.resolve([]);
    /** What another visit left, while the user chooses its files */
    private continued?: IUploadRecord;
    /** The window of the browser that is open */
    private input?: HTMLInputElement;

    /** The one that is on the screen: what is uploaded is offered for it */
    public readonly folder = signal<Folder | undefined>(undefined);
    /** Files that were chosen, and are already in Vitral */
    public readonly repeated = this.known.asReadonly();
    /** Looking at what was chosen: a folder can have thousands of files */
    public readonly checking = this.looking.asReadonly();
    /** The browser is asking for permission: doing it twice would upload it twice */
    public readonly resuming = this.going.asReadonly();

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
    public remember({ dataTransfer }: DragEvent) {
        this.dropped = dataTransfer ? droppedHandles(dataTransfer) : Promise.resolve([]);
        this.dropped.catch(() => {});
    }

    public async drop(files: LlDroppedFile[]) {
        await this.offer({
            files: files.map(({ file, path }) => ({ file, path: folderOf(path) })),
            handles: await this.dropped.catch(() => []),
        });
    }

    /** With the window of the browser that can be remembered or, where there is none, with the usual one */
    public async pick(folder: boolean) {
        const app = this.transfers.app;

        if (!app && !canRemember(folder)) {
            this.ask(folder);
            return;
        }

        this.looking.set(true);
        await this.feedback.attempt(async () => {
            const picked = await (app ? (await app).pick(folder) : pick(folder));

            if (picked) {
                await this.offer(picked);
            } else {
                this.continued = undefined;
            }
        });
        this.looking.set(false);
    }

    /** Goes on with what another visit left */
    public async goOn(record: IUploadRecord) {
        if (record.handles.length) {
            await this.resume(record);
        } else {
            this.continued = record;
            await this.pick(record.entries.some(({ path }) => path));
        }
    }

    public discard(record: IUploadRecord) {
        return this.feedback.attempt(() => this.store.discard(record));
    }

    public again() {
        const { files, handles } = this.known()!;

        this.forgetRepeated();
        void this.upload(files, handles);
    }

    public forgetRepeated() {
        this.known.set(undefined);
    }

    /** The usual window of the browser. Some only open it for what is in the page */
    private ask(folder: boolean) {
        const input = document.createElement('input');

        this.input?.remove();
        this.input = input;
        input.type = 'file';
        input.multiple = true;
        input.webkitdirectory = folder;
        input.hidden = true;
        input.addEventListener('change', () => {
            const files = [...(input.files ?? [])];

            input.remove();
            void this.offer({
                files: files.map((file) => ({ file, path: folderOf(file.webkitRelativePath ?? '') })),
                handles: [],
            });
        });
        input.addEventListener('cancel', () => {
            input.remove();
            this.continued = undefined;
        });
        document.body.append(input);
        input.click();
    }

    private async offer({ files, handles }: IPicked) {
        const { continued } = this;
        const wanted = withoutRubbish(files);

        this.continued = undefined;

        if (continued) {
            await this.resume(continued, wanted);
            return;
        }

        // What was going can finish, but nothing new begins
        if (!this.session.canUpload()) {
            this.feedback.refuse('files.readOnly');
            return;
        }

        this.forgetRepeated();
        this.looking.set(true);
        const { fresh, known } = await this.transfers.divide(this.transfers.withoutRunning(wanted));
        // What was left to prepare is prepared with the rest, or it would be the only one without its tags
        const drafts = await this.store.draftsOf(known);
        this.looking.set(false);

        if (known.length) {
            this.known.set({ files: known, handles });
        }

        await this.upload(fresh, handles, drafts);
    }

    private async resume(record: IUploadRecord, files?: IPickedFile[]) {
        if (this.going()) {
            return;
        }

        this.going.set(true);
        await this.feedback.attempt(
            async () => {
                const missing = await this.store.goOn(record, files);

                if (missing) {
                    this.feedback.refuse('files.halfway.missing', { count: missing });
                }
            },
            (error) => ((error as Error).name === 'NotAllowedError' ? 'files.halfway.denied' : 'error'),
        );
        this.going.set(false);
    }

    /** They are uploaded while the user prepares them */
    private async upload(files: IPickedFile[], handles: Remembered[], drafts: VitralFile[] = []) {
        if (!files.length && !drafts.length) {
            return;
        }

        await this.feedback.attempt(async () => {
            // With its forms, it is a good part of the page: only when it is needed
            const { FileDialog } = await import('./components/file-dialog/file-dialog');

            this.prepare(FileDialog, files, handles, drafts);
        });
    }

    private prepare(dialog: Type<unknown>, files: IPickedFile[], handles: Remembered[], drafts: VitralFile[]) {
        const transfers = this.transfers.upload(files, handles);
        const folder = this.folder();
        const data: IFileDialogData = {
            files: drafts,
            transfers,
            folder,
            tagIds: folder ? this.library.tagsFor(folder) : [],
        };

        this.dialog.open(dialog, { data }).closed.subscribe(() => {
            // Whoever leaves it for later has already said what it wants for all of them
            this.transfers.decide(transfers, !!this.session.me()?.removeLocation);
        });
    }
}
