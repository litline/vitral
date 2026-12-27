import { DialogRef } from '@angular/cdk/dialog';
import { DatePipe } from '@angular/common';
import { afterNextRender, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';

import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';

import { LlAlert } from '@litline/design/alert';
import { LlButton } from '@litline/design/button';
import { LlCheckbox } from '@litline/design/checkbox';
import { LlCopyButton } from '@litline/design/clipboard';
import { LlOption } from '@litline/design/core';
import { LL_DIALOG, LL_DIALOG_DATA } from '@litline/design/dialog';
import { LL_FORM_FIELD_DIRECTIVES } from '@litline/design/form-field';
import { LlInput } from '@litline/design/input';
import { LlSelect } from '@litline/design/select';

import { Folder, Share, ShareCheck, ShareTarget, VitralFile } from '@package';

import { BytesPipe } from '@common/pipes/bytes.pipe';

import { FilesStore } from '../../../files/files.store';

import { shareError } from '../../functions/share-error.function';
import { SharesStore } from '../../shares.store';

/** What to share, or a link that already exists */
export type IShareDialogData = { folder: Folder } | { files: VitralFile[] } | { share: Share };

const DAY = 24 * 60 * 60_000;
/** Days that a link can last. 0: it does not expire */
const DURATIONS = [1, 7, 30, 90, 365, 0];
const USUAL = 30;
/** The date it already has */
const SAME = -1;

/** Creates a link, and ends with its address. Or changes one */
@Component({
    selector: 'app-share-dialog',
    imports: [
        ...LL_DIALOG,
        ...LL_FORM_FIELD_DIRECTIVES,
        BytesPipe,
        DatePipe,
        FormsModule,
        LlAlert,
        LlButton,
        LlCheckbox,
        LlCopyButton,
        LlInput,
        LlOption,
        LlSelect,
        TranslocoPipe,
    ],
    templateUrl: './share-dialog.html',
    styleUrl: './share-dialog.scss',
})
export class ShareDialog {
    protected readonly ref = inject<DialogRef<void>>(DialogRef);

    private readonly data = inject<IShareDialogData>(LL_DIALOG_DATA);
    private readonly files = inject(FilesStore);
    private readonly store = inject(SharesStore);
    private readonly transloco = inject(TranslocoService);

    /** The one that is changed */
    protected readonly share = 'share' in this.data ? this.data.share : undefined;
    private readonly target: ShareTarget =
        'folder' in this.data
            ? { folderId: this.data.folder.id }
            : { fileIds: 'files' in this.data ? this.data.files.map(({ id }) => id) : [] };

    protected readonly durations = this.share ? [SAME, ...DURATIONS] : DURATIONS;
    protected readonly title = signal(this.named());
    protected readonly days = signal(this.share ? SAME : USUAL);
    protected readonly note = signal(this.share?.note ?? '');
    protected readonly locked = signal(!!this.share?.hasPassword);
    protected readonly password = signal('');
    protected readonly withoutLocation = signal(false);

    protected readonly found = signal<ShareCheck | undefined>(undefined);
    protected readonly created = signal<Share | undefined>(undefined);
    protected readonly failure = signal('');
    protected readonly working = signal(false);
    /** Files that do not say their place anymore. With many, it takes a while */
    protected readonly cleaned = signal(0);
    /** The API would say no */
    protected readonly useless = computed(() => !this.share && this.found()?.files === 0);

    constructor() {
        if (!this.share) {
            afterNextRender(() => void this.check());
        }
    }

    protected async save() {
        this.working.set(true);
        this.failure.set('');

        try {
            if (this.share) {
                await this.store.update(this.share, {
                    title: this.title(),
                    note: this.note(),
                    ...(this.days() !== SAME && { expiresAt: this.expiry() }),
                    // Empty, with one before: it stays
                    ...((!this.locked() || this.password()) && { password: this.locked() ? this.password() : null }),
                });
                this.ref.close();
            } else {
                await this.clean();
                this.created.set(
                    await this.store.create({
                        ...this.target,
                        title: this.title(),
                        note: this.note(),
                        expiresAt: this.expiry(),
                        password: this.locked() ? this.password() : null,
                    }),
                );
            }
        } catch (error) {
            this.failure.set(shareError(error));
        }

        this.working.set(false);
    }

    protected async check() {
        this.failure.set('');

        try {
            this.found.set(await this.store.check(this.target));
        } catch (error) {
            this.failure.set(shareError(error));
        }
    }

    /** Before the link exists: nobody can download them with it */
    private async clean() {
        if (!this.withoutLocation()) {
            return;
        }

        this.cleaned.set(0);

        try {
            await this.store.removeLocations(this.found()!.located, () => this.cleaned.update((count) => count + 1));
        } finally {
            // Some may have changed before it failed
            await Promise.all([this.check(), this.files.reload()]).catch(() => {});
        }
    }

    private expiry() {
        return this.days() ? new Date(Date.now() + this.days() * DAY).toISOString() : null;
    }

    private named() {
        if ('share' in this.data) {
            return this.data.share.title;
        }

        if ('folder' in this.data) {
            return this.data.folder.name;
        }

        const { files } = this.data;

        return files.length === 1
            ? files[0].name
            : this.transloco.translate('transfers.files', { count: files.length });
    }
}
