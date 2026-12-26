import { Component, computed, inject, input } from '@angular/core';

import { TranslocoPipe } from '@jsverse/transloco';

import { LcButton } from '@xutyxd/lucernario/button';
import { LC_CARD } from '@xutyxd/lucernario/card';
import { LcParts } from '@xutyxd/lucernario/parts';

import { BytesPipe } from '@common/pipes/bytes.pipe';

import { ITransferItem, TransfersStore } from '../../transfers.store';

/** One upload or download: how it goes, and what can be done with it */
@Component({
    selector: 'app-transfer-card',
    imports: [...LC_CARD, BytesPipe, LcButton, LcParts, TranslocoPipe],
    templateUrl: './transfer-card.html',
    styleUrl: './transfer-card.scss',
})
export class TransferCard {
    public readonly item = input.required<ITransferItem>();

    protected readonly transfers = inject(TransfersStore);

    /** What happens, as a key of the translations */
    protected readonly title = computed(() => {
        const { kind, status } = this.item();

        return `transfers.${kind}.${status}`;
    });
    protected readonly live = computed(() => ['waiting', 'working'].includes(this.item().status));
}
