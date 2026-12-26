import { Component, inject, input } from '@angular/core';

import { TranslocoPipe } from '@jsverse/transloco';

import { LlIconButton } from '@litline/design/button';
import { LlIcon } from '@litline/design/icon';

import { BytesPipe } from '@common/pipes/bytes.pipe';

import { ITransferItem, TransfersStore } from '../../transfers.store';

/** One that is not moving, in a line */
@Component({
    selector: 'app-transfer-row',
    imports: [BytesPipe, LlIcon, LlIconButton, TranslocoPipe],
    template: `
        @let transfer = item();
        <ll-icon class="transfer-row__kind" [size]="20">{{ transfer.kind === 'upload' ? 'upload' : 'download' }}</ll-icon>
        <div>
            <p class="ll-body-md vitral-break">{{ transfer.name }}</p>
            <p class="ll-body-sm vitral-muted ll-tabular">
                {{ 'transfers.' + transfer.kind + '.' + transfer.status | transloco }} ·
                @if (transfer.failure) {
                    {{ 'transfers.failures.' + transfer.failure | transloco }}
                } @else if (transfer.bytes) {
                    {{
                        'transfers.progress'
                            | transloco: { done: transfer.bytes | bytes, total: transfer.size | bytes }
                    }}
                } @else {
                    {{ transfer.size | bytes }}
                }
            </p>
        </div>
        @if (transfer.status === 'waiting') {
            <button
                ll-icon-button="text"
                type="button"
                [attr.aria-label]="('transfers.pause' | transloco) + ': ' + transfer.name"
                (click)="transfers.pause(transfer.id)"
            >
                <ll-icon>pause</ll-icon>
            </button>
        } @else if (transfer.status === 'paused' || transfer.status === 'failed') {
            <button
                ll-icon-button="text"
                type="button"
                [attr.aria-label]="('transfers.resume' | transloco) + ': ' + transfer.name"
                (click)="transfers.resume(transfer.id)"
            >
                <ll-icon>play_arrow</ll-icon>
            </button>
        }
        <button
            ll-icon-button="text"
            type="button"
            [attr.aria-label]="('transfers.cancel' | transloco) + ': ' + transfer.name"
            (click)="transfer.status === 'done' ? transfers.forget(transfer.id) : transfers.cancel(transfer.id)"
        >
            <ll-icon>close</ll-icon>
        </button>
    `,
    styles: `
        :host {
            display: flex;
            align-items: center;
            gap: 4px;
            min-height: 56px;
        }

        .transfer-row__kind {
            margin-inline-end: 10px;
            color: var(--ll-ink-soft);
        }

        div {
            flex: 1;
            min-width: 0;
        }

        p {
            margin: 0;
        }
    `,
})
export class TransferRow {
    public readonly item = input.required<ITransferItem>();

    protected readonly transfers = inject(TransfersStore);
}
