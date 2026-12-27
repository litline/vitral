import { DecimalPipe } from '@angular/common';
import { Component, computed, inject, input, output } from '@angular/core';

import { TranslocoPipe } from '@jsverse/transloco';

import { LlSpark } from '@litline/design/badge';
import { LlButton } from '@litline/design/button';
import { LlColor } from '@litline/design/core';
import { LlParts } from '@litline/design/parts';
import { LlProgressBar } from '@litline/design/progress-bar';
import { LL_VIEWER } from '@litline/design/viewer';

import { roughTime } from '@common/functions/rough-time.function';
import { BytesPipe } from '@common/pipes/bytes.pipe';

import { ITransferItem, TransfersStore } from '../../transfers.store';
import { IBatchPlace, IBatchView } from '../../upload-batch.class';

/** Reasons are repeated: a full disk fails for all of them */
const MOST_FAILED = 5;

/** Hundreds or thousands of files that were chosen at once, by their folders: a dot is lit when one has arrived */
@Component({
    selector: 'app-transfer-batch',
    imports: [...LL_VIEWER, BytesPipe, DecimalPipe, LlButton, LlParts, LlProgressBar, LlSpark, TranslocoPipe],
    templateUrl: './transfer-batch.html',
    styleUrl: './transfer-batch.scss',
})
export class TransferBatch {
    public readonly batch = input.required<IBatchView>();
    /** It is asked before */
    public readonly cancelled = output<void>();

    protected readonly transfers = inject(TransfersStore);

    protected readonly state = computed(() => {
        const { live, paused } = this.batch();

        if (live) {
            return 'working';
        }

        return paused ? 'paused' : 'failed';
    });
    protected readonly color = computed<LlColor>(
        () => ({ working: 'app', paused: 'neutral', failed: 'error' })[this.state()] as LlColor,
    );
    protected readonly left = computed(() => {
        const { size, bytes, speed } = this.batch();

        return speed ? roughTime((size - bytes) / speed) : undefined;
    });
    protected readonly failed = computed(() => this.batch().failed.slice(0, MOST_FAILED));

    /** `20 Golpes`, and apart, where it is */
    protected nameOf({ path }: IBatchPlace) {
        return path.split('/').at(-1)!;
    }

    protected aboveOf({ path }: IBatchPlace) {
        // The first one is already the title
        return path.split('/').slice(this.batch().name ? 1 : 0, -1).join(' / ');
    }

    protected percentOf({ bytes, size }: ITransferItem) {
        return size ? Math.floor((bytes / size) * 100) : 100;
    }
}
