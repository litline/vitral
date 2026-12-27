import { Component, computed, inject, input } from '@angular/core';

import { TranslocoPipe } from '@jsverse/transloco';

import { LlSpark } from '@litline/design/badge';
import { LlButton } from '@litline/design/button';
import { LlColor } from '@litline/design/core';
import { LlParts } from '@litline/design/parts';
import { LL_VIEWER } from '@litline/design/viewer';

import { BytesPipe } from '@common/pipes/bytes.pipe';

import { ITransferItem, TransfersStore, ZIP } from '../../transfers.store';

/** One upload or download: how it goes, and what can be done with it */
@Component({
    selector: 'app-transfer-card',
    imports: [...LL_VIEWER, BytesPipe, LlButton, LlParts, LlSpark, TranslocoPipe],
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
    protected readonly percent = computed(() => {
        const { bytes, size } = this.item();

        return size ? Math.floor((bytes / size) * 100) : 100;
    });
    protected readonly color = computed<LlColor>(() => {
        const { status } = this.item();

        if (status === 'failed') {
            return 'error';
        }

        return status === 'choosing' || status === 'done' ? 'warning' : 'app';
    });
    /** A ZIP that lost one of its files: it can not go on, only start with the ones that are left */
    protected readonly outdated = computed(() => this.item().file === ZIP && this.item().failure === 'NOT_FOUND');
    protected readonly again = computed(() => {
        if (this.outdated()) {
            return 'transfers.zip.restart';
        }

        return this.item().status === 'paused' ? 'transfers.resume' : 'transfers.retry';
    });
    protected readonly live = computed(() => ['waiting', 'working'].includes(this.item().status));
}
