import { Component, computed, inject } from '@angular/core';

import { TranslocoPipe } from '@jsverse/transloco';

import { LcAlert } from '@xutyxd/lucernario/alert';

import { TransfersStore } from '../../transfers.store';
import { TransferCard } from '../transfer-card/transfer-card';

/** With hundreds of files, only the first ones have a card */
const MAX_CARDS = 5;

/** Everything that goes up or down in this page */
@Component({
    selector: 'app-transfer-list',
    imports: [LcAlert, TranslocoPipe, TransferCard],
    template: `
        @if (problem(); as problem) {
            <lc-alert color="tertiary" icon="info">
                {{ 'transfers.problems.' + problem | transloco }}
                @if (problem === 'blocked' && transfers.appUrl(); as appUrl) {
                    <a [href]="appUrl" target="_blank" rel="noopener">{{ 'transfers.app' | transloco }}</a>
                }
            </lc-alert>
        }
        @for (item of cards(); track item.id) {
            <app-transfer-card [item]="item" />
        }
        @if (more(); as more) {
            <p class="lc-body-sm vitral-muted">{{ 'transfers.more' | transloco: { count: more } }}</p>
        }
    `,
    styles: `
        :host {
            display: grid;
            gap: 20px;
        }

        p {
            margin: 0;
        }

        a {
            color: inherit;
        }
    `,
})
export class TransferList {
    protected readonly transfers = inject(TransfersStore);

    protected readonly problem = computed(() => {
        const state = this.transfers.state();

        if (state === 'working' && this.transfers.relayed()) {
            return 'relayed';
        }

        return state === 'offline' || state === 'unavailable' || state === 'blocked' ? state : undefined;
    });
    protected readonly cards = computed(() => this.transfers.items().slice(0, MAX_CARDS));
    protected readonly more = computed(() => this.transfers.items().length - this.cards().length);
}
