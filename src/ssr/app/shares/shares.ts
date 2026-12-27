import { NgTemplateOutlet } from '@angular/common';
import { Component, inject, LOCALE_ID } from '@angular/core';
import { RouterLink } from '@angular/router';

import { TranslocoPipe } from '@jsverse/transloco';

import { LlSpark } from '@litline/design/badge';
import { LlButton, LlIconButton } from '@litline/design/button';
import { LlCopyButton } from '@litline/design/clipboard';
import { LlDialog } from '@litline/design/dialog';
import { LlIcon } from '@litline/design/icon';
import { LL_MENU } from '@litline/design/menu';
import { LL_TABLE } from '@litline/design/table';

import { Share } from '@package';

import { BytesPipe } from '@common/pipes/bytes.pipe';
import { FeedbackService } from '@common/services/feedback.service';
import { SessionStore } from '@common/stores/session.store';

import { IShareDialogData, ShareDialog } from './components/share-dialog/share-dialog';
import { ShareChangesDialog } from './components/share-changes-dialog/share-changes-dialog';
import { ShareFilesDialog } from './components/share-files-dialog/share-files-dialog';
import { timeAgo } from './functions/time-ago.function';
import { timeLeft } from './functions/time-left.function';
import { SharesStore } from './shares.store';

/** Every link of the user: what it is, how long it lasts, and how to stop it */
@Component({
    selector: 'app-shares',
    imports: [
        ...LL_MENU,
        ...LL_TABLE,
        BytesPipe,
        LlButton,
        LlCopyButton,
        LlIcon,
        LlIconButton,
        LlSpark,
        NgTemplateOutlet,
        RouterLink,
        TranslocoPipe,
    ],
    templateUrl: './shares.html',
    styleUrl: './shares.scss',
})
export class Shares {
    private readonly dialog = inject(LlDialog);
    private readonly feedback = inject(FeedbackService);
    private readonly locale = inject(LOCALE_ID);

    protected readonly session = inject(SessionStore);
    protected readonly store = inject(SharesStore);
    protected readonly columns = ['name', 'files', 'opened', 'ends', 'actions'];
    protected readonly trackById = (_: number, { id }: Share) => id;

    protected left(expiresAt: string) {
        return timeLeft(expiresAt, this.locale);
    }

    protected ago(at: string) {
        return timeAgo(at, this.locale);
    }

    protected review(share: Share) {
        this.dialog.open(ShareChangesDialog, { data: { share } });
    }

    protected change(share: Share) {
        this.dialog.open(ShareDialog, { data: { share } satisfies IShareDialogData });
    }

    protected files(share: Share) {
        this.dialog.open(ShareFilesDialog, { data: { share } });
    }

    protected async close(share: Share) {
        const open = !share.closed && !share.expired;

        // The others do not open anymore: there is nothing to lose
        if (!open || (await this.feedback.confirm('shares.revoke', { name: share.title }))) {
            await this.feedback.attempt(() => this.store.close(share));
        }
    }
}
