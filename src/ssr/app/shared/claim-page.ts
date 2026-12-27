import { DatePipe } from '@angular/common';
import { afterNextRender, Component, effect, inject, input, signal, untracked } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';

import { TranslocoPipe } from '@jsverse/transloco';

import { LlButton } from '@litline/design/button';
import { LlIcon } from '@litline/design/icon';
import { LlProgressBar } from '@litline/design/progress-bar';

import { ClaimStatus } from '@package';

import { CommonTokens } from '@common/common.tokens';

import { PublicPage } from './components/public-page/public-page';

/** How a claim goes. Only whoever sent it has the address */
@Component({
    selector: 'app-claim-page',
    imports: [DatePipe, LlButton, LlIcon, LlProgressBar, PublicPage, TranslocoPipe],
    template: `
        <app-public-page>
            @if (claim(); as claim) {
                <h1 class="ll-headline-lg">{{ 'claims.status.' + claim.state + '.title' | transloco }}</h1>
                <p class="ll-body-md vitral-muted">{{ 'claims.status.' + claim.state + '.text' | transloco }}</p>
                @if (claim.answer) {
                    <p class="ll-body-md claim-page__answer">{{ claim.answer }}</p>
                }
                <p class="ll-body-sm vitral-muted">
                    {{ 'claims.sent' | transloco: { date: (claim.createdAt | date: 'longDate') } }}
                    @if (claim.decidedAt; as decided) {
                        · {{ 'claims.decided' | transloco: { date: (decided | date: 'longDate') } }}
                    }
                </p>
            } @else if (failure(); as failure) {
                <h1 class="ll-headline-lg">
                    {{ (failure === 'gone' ? 'claims.status.gone.title' : 'broken.title') | transloco }}
                </h1>
                <p class="ll-body-md vitral-muted">
                    {{ (failure === 'gone' ? 'claims.status.gone.text' : 'broken.text') | transloco }}
                </p>
                @if (failure === 'broken') {
                    <button ll-button type="button" (click)="load(id(), key() ?? '')">
                        <ll-icon>refresh</ll-icon> {{ 'broken.retry' | transloco }}
                    </button>
                }
            } @else {
                <ll-progress-bar mode="indeterminate" [attr.aria-label]="'ll.loading' | transloco" />
            }
        </app-public-page>
    `,
    styles: `
        p,
        button {
            max-width: 65ch;
            margin-top: 12px !important;
        }

        .claim-page__answer {
            padding-block: 14px;
            border-block: 1px solid var(--ll-seam);
            white-space: pre-line;
            overflow-wrap: anywhere;
        }
    `,
})
export class ClaimPage {
    public readonly id = input('');

    private readonly api = inject(CommonTokens.API);
    private readonly here = signal(false);
    /** Only the browser knows it */
    protected readonly key = toSignal(inject(ActivatedRoute).fragment);
    protected readonly claim = signal<ClaimStatus | undefined>(undefined);
    protected readonly failure = signal<'gone' | 'broken' | undefined>(undefined);

    constructor() {
        afterNextRender(() => this.here.set(true));
        effect(() => {
            const [id, key] = [this.id(), this.key()];

            if (this.here()) {
                untracked(() => void this.load(id, key ?? ''));
            }
        });
    }

    protected async load(id: string, key: string) {
        this.failure.set(undefined);
        this.claim.set(undefined);

        try {
            this.claim.set(await this.api.shared.claimStatus(id, key));
        } catch (error) {
            const { status } = error as { status?: number };

            this.failure.set(status === 404 || status === 400 ? 'gone' : 'broken');
        }
    }
}
