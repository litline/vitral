import { DatePipe } from '@angular/common';
import { Component, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';

import { TranslocoPipe } from '@jsverse/transloco';

import { LlSpark } from '@litline/design/badge';
import { LlButton } from '@litline/design/button';
import { LlDialog } from '@litline/design/dialog';

import { Claim, ClaimDecision } from '@package';

import { FeedbackService } from '@common/services/feedback.service';
import { SessionStore } from '@common/stores/session.store';

import { AdminStore } from '../../admin.store';

import { DecisionDialog } from '../decision-dialog/decision-dialog';

/** What somebody has said against a link. Nothing is closed until it is decided here */
@Component({
    selector: 'app-claims',
    imports: [DatePipe, LlButton, LlSpark, TranslocoPipe],
    templateUrl: './claims.html',
    styleUrl: './claims.scss',
})
export class Claims {
    private readonly dialog = inject(LlDialog);
    private readonly feedback = inject(FeedbackService);

    protected readonly session = inject(SessionStore);
    protected readonly store = inject(AdminStore);

    protected async decide(claim: Claim, accept: boolean) {
        const decision = await firstValueFrom(
            this.dialog.open<ClaimDecision>(DecisionDialog, { data: { claim, accept } }).closed,
            { defaultValue: undefined },
        );

        if (decision) {
            await this.feedback.attempt(
                () => this.store.decide(claim, decision),
                (error) => ((error as { code?: string }).code === 'CLAIM_DECIDED' ? 'claims.late' : 'error'),
            );
        }
    }

    protected async unblock(claim: Claim) {
        if (await this.feedback.confirm('claims.unblock')) {
            await this.feedback.attempt(() => this.store.unblock(claim));
        }
    }

    protected files({ claimed, share }: Claim) {
        return (claimed.length ? claimed : share.files).join(', ');
    }
}
