import { DatePipe, DecimalPipe } from '@angular/common';
import { afterNextRender, Component, computed, DestroyRef, effect, inject } from '@angular/core';
import { RouterLink } from '@angular/router';

import { TranslocoPipe } from '@jsverse/transloco';

import { LlAlert } from '@litline/design/alert';
import { LlSpark } from '@litline/design/badge';
import { LlButton, LlIconButton } from '@litline/design/button';
import { LlIcon } from '@litline/design/icon';
import { LlProgressBar } from '@litline/design/progress-bar';

import { partCount } from '../../../transfer/protocol/parts.function';
import { formatDuration } from '@common/functions/format-duration.function';
import { BytesPipe } from '@common/pipes/bytes.pipe';
import { FeedbackService } from '@common/services/feedback.service';
import { InstallersStore } from '@common/stores/installers.store';

import { isPhoneApp } from '../../../transfer/app/is-app.function';

import { FilesStore } from '../files/files.store';
import { UploadsService } from '../files/uploads.service';

import { TransferBatch } from './components/transfer-batch/transfer-batch';
import { TransferCard } from './components/transfer-card/transfer-card';
import { TransferRow } from './components/transfer-row/transfer-row';
import { TransfersStore } from './transfers.store';
import { IBatchView } from './upload-batch.class';

/** With hundreds of files, only some are seen whole, and some more in one line */
const MAX_CARDS = 6;
const MAX_ROWS = 50;
/** How often it is asked how the uploads of another device go */
const LOOK = 5000;

/** Everything that goes up or down, what was left halfway, and what has already ended */
@Component({
    selector: 'app-transfers',
    imports: [
        BytesPipe,
        DatePipe,
        DecimalPipe,
        LlAlert,
        LlButton,
        LlIcon,
        LlIconButton,
        LlProgressBar,
        LlSpark,
        RouterLink,
        TransferBatch,
        TransferCard,
        TransferRow,
        TranslocoPipe,
    ],
    templateUrl: './transfers.html',
    styleUrl: './transfers.scss',
})
export class Transfers {
    private readonly feedback = inject(FeedbackService);

    protected readonly files = inject(FilesStore);
    protected readonly installers = inject(InstallersStore);
    protected readonly transfers = inject(TransfersStore);
    protected readonly uploads = inject(UploadsService);
    protected readonly phone = isPhoneApp();
    protected readonly duration = formatDuration;

    protected readonly problem = computed(() => {
        const state = this.transfers.state();

        if (state === 'working' && this.transfers.relayed()) {
            return 'relayed';
        }

        return state === 'offline' || state === 'unavailable' || state === 'blocked' ? state : undefined;
    });
    /** What is not in a group of many */
    private readonly loose = computed(() => this.transfers.items().filter(({ batch }) => !batch));
    /** What moves, or needs the user */
    protected readonly cards = computed(() =>
        this.loose()
            .filter(({ status }) => status !== 'waiting' && status !== 'paused')
            .slice(0, MAX_CARDS),
    );
    private readonly others = computed(() => {
        const cards = new Set(this.cards());

        return this.loose().filter((item) => !cards.has(item));
    });
    protected readonly rows = computed(() => this.others().slice(0, MAX_ROWS));
    protected readonly more = computed(() => this.others().length - this.rows().length);
    /** Many that were chosen at once, and nothing else: what is said of all of them would be said twice */
    protected readonly alone = computed(() => this.transfers.many().length === 1 && !this.loose().length);
    protected readonly elsewhere = computed(() =>
        this.files.elsewhere().map(({ id, name, size, partSize, parts }) => ({
            id,
            name,
            percent: Math.floor((parts.length / Math.max(1, partCount(size, partSize))) * 100),
        })),
    );
    /** What this browser remembers, together when the same has to be done: it is said once */
    protected readonly halfway = computed(() => {
        const goOn = this.transfers.app ? 'files.halfway.app' : 'files.halfway.text';
        const records = this.transfers.unfinished();

        return [
            { why: goOn, records: records.filter(({ handles }) => handles.length) },
            { why: 'files.halfway.choose', records: records.filter(({ handles }) => !handles.length) },
        ].filter((group) => group.records.length);
    });
    protected readonly live = computed(() =>
        this.transfers.items().some(({ status }) => status === 'waiting' || status === 'working'),
    );
    protected readonly stopped = computed(() =>
        this.transfers.items().some(({ status }) => status === 'paused' || status === 'failed'),
    );
    protected readonly empty = computed(
        () =>
            !this.transfers.items().length &&
            !this.transfers.unfinished().length &&
            !this.files.unfinished().length &&
            !this.elsewhere().length &&
            !this.transfers.history().length,
    );

    constructor() {
        // Without it, only what this browser remembers is seen
        afterNextRender(() => void this.files.loadUnfinished().catch(() => {}));

        // Nobody tells this device how the others go
        let looking: ReturnType<typeof setTimeout> | undefined;
        const look = () => {
            looking = setTimeout(() => void this.files.loadUnfinished().catch(look), LOOK);
        };
        inject(DestroyRef).onDestroy(() => clearTimeout(looking));
        effect(() => {
            clearTimeout(looking);

            if (this.elsewhere().length) {
                look();
            }
        });
    }

    protected async cancelAll({ id, name, count, done }: IBatchView) {
        if (await this.feedback.confirm('transfers.batch.cancel', { name, count: count - done })) {
            await this.transfers.cancelAll(id);
        }
    }

    protected cancelUpload(id: string) {
        return this.feedback.attempt(() => this.files.cancelUpload(id));
    }

    protected reveal(target: string) {
        return this.feedback.attempt(async () => (await this.transfers.app)?.reveal(target));
    }
}
