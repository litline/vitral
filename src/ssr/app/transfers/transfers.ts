import { DatePipe } from '@angular/common';
import { afterNextRender, Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';

import { TranslocoPipe } from '@jsverse/transloco';

import { LlAlert } from '@litline/design/alert';
import { LlButton, LlIconButton } from '@litline/design/button';
import { LlIcon } from '@litline/design/icon';
import { LlProgressBar } from '@litline/design/progress-bar';

import { formatDuration } from '@common/functions/format-duration.function';
import { BytesPipe } from '@common/pipes/bytes.pipe';
import { FeedbackService } from '@common/services/feedback.service';
import { InstallersStore } from '@common/stores/installers.store';

import { isPhoneApp } from '../../../transfer/app/is-app.function';

import { FilesStore } from '../files/files.store';
import { UploadsService } from '../files/uploads.service';

import { TransferCard } from './components/transfer-card/transfer-card';
import { TransferRow } from './components/transfer-row/transfer-row';
import { TransfersStore } from './transfers.store';

/** With hundreds of files, only some are seen whole, and some more in one line */
const MAX_CARDS = 6;
const MAX_ROWS = 50;

/** Everything that goes up or down, what was left halfway, and what has already ended */
@Component({
    selector: 'app-transfers',
    imports: [
        BytesPipe,
        DatePipe,
        LlAlert,
        LlButton,
        LlIcon,
        LlIconButton,
        LlProgressBar,
        RouterLink,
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
    /** What moves, or needs the user */
    protected readonly cards = computed(() =>
        this.transfers
            .items()
            .filter(({ status }) => status !== 'waiting' && status !== 'paused')
            .slice(0, MAX_CARDS),
    );
    private readonly others = computed(() => {
        const cards = new Set(this.cards());

        return this.transfers.items().filter((item) => !cards.has(item));
    });
    protected readonly rows = computed(() => this.others().slice(0, MAX_ROWS));
    protected readonly more = computed(() => this.others().length - this.rows().length);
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
            !this.transfers.history().length,
    );

    constructor() {
        // Without it, only what this browser remembers is seen
        afterNextRender(() => void this.files.loadUnfinished().catch(() => {}));
    }

    protected cancelUpload(id: string) {
        return this.feedback.attempt(() => this.files.cancelUpload(id));
    }

    protected reveal(target: string) {
        return this.feedback.attempt(async () => (await this.transfers.app)?.reveal(target));
    }
}
