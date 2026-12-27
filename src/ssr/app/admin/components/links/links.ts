import { NgTemplateOutlet } from '@angular/common';
import { Component, inject, LOCALE_ID } from '@angular/core';
import { firstValueFrom } from 'rxjs';

import { TranslocoPipe } from '@jsverse/transloco';

import { LlButton } from '@litline/design/button';
import { LlDialog } from '@litline/design/dialog';
import { LlIcon } from '@litline/design/icon';
import { LL_TABLE } from '@litline/design/table';

import { AdminLink } from '@package';

import { BytesPipe } from '@common/pipes/bytes.pipe';
import { FeedbackService } from '@common/services/feedback.service';
import { SessionStore } from '@common/stores/session.store';

import { timeAgo } from '../../../shares/functions/time-ago.function';
import { timeLeft } from '../../../shares/functions/time-left.function';
import { AdminStore } from '../../admin.store';
import { IReasonDialogData, ReasonDialog } from '../reason-dialog/reason-dialog';

/** The links of everybody: whose they are and how much they are used, never how to open them */
@Component({
    selector: 'app-links',
    imports: [...LL_TABLE, BytesPipe, LlButton, LlIcon, NgTemplateOutlet, TranslocoPipe],
    templateUrl: './links.html',
    styleUrl: './links.scss',
})
export class Links {
    private readonly dialog = inject(LlDialog);
    private readonly feedback = inject(FeedbackService);
    private readonly locale = inject(LOCALE_ID);

    protected readonly session = inject(SessionStore);
    protected readonly store = inject(AdminStore);
    protected readonly columns = ['title', 'owner', 'files', 'opened', 'state', 'actions'];
    protected readonly trackById = (_: number, { id }: AdminLink) => id;

    protected ago(at: string) {
        return timeAgo(at, this.locale);
    }

    protected left(expiresAt: string) {
        return timeLeft(expiresAt, this.locale).text;
    }

    protected async close(link: AdminLink) {
        const { title, owner } = link;
        const reason = await firstValueFrom(
            this.dialog.open<string>(ReasonDialog, {
                data: { key: 'admin.links.close', params: { title, name: owner.name } } satisfies IReasonDialogData,
            }).closed,
            { defaultValue: undefined },
        );

        // An empty one is also an answer
        if (reason !== undefined) {
            await this.feedback.attempt(() => this.store.closeLink(link, reason));
        }
    }
}
