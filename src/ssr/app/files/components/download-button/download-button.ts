import { booleanAttribute, Component, computed, inject, input } from '@angular/core';
import { Router } from '@angular/router';

import { TranslocoPipe } from '@jsverse/transloco';

import { LlButton, LlIconButton } from '@litline/design/button';
import { LlIcon } from '@litline/design/icon';

import { VitralFile } from '@package';

import { FeedbackService } from '@common/services/feedback.service';

import type { TransferStatus } from '../../../../../transfer/browser/transfer.class';

import { TransfersStore } from '../../../transfers/transfers.store';

interface ILook {
    icon: string;
    /** What the wide one says */
    text: string;
    /** With the name of the file, for the one that is only an icon */
    label: string;
}

const START: ILook = { icon: 'download', text: 'details.download', label: 'files.download' };
const MOVING: ILook = { icon: 'downloading', text: 'transfers.download.working', label: 'files.downloading' };
const GO_ON: ILook = { icon: 'play_arrow', text: 'transfers.resume', label: 'files.goOn' };
const ENDED: ILook = { icon: 'check', text: 'transfers.download.done', label: 'files.downloaded' };

const LOOKS: Record<TransferStatus, ILook> = {
    waiting: MOVING,
    working: MOVING,
    finishing: { ...MOVING, text: 'transfers.download.finishing' },
    choosing: { icon: 'save', text: 'transfers.download.choosing', label: 'files.choosing' },
    paused: GO_ON,
    failed: GO_ON,
    done: ENDED,
};

/** Downloads a file and says, right there, how it goes. Pressing it again does not download it twice */
@Component({
    selector: 'app-download-button',
    imports: [LlButton, LlIcon, LlIconButton, TranslocoPipe],
    templateUrl: './download-button.html',
    styleUrl: './download-button.scss',
})
export class DownloadButton {
    public readonly file = input.required<VitralFile>();
    /** With text, where it is the main thing to do */
    public readonly wide = input(false, { transform: booleanAttribute });

    private readonly feedback = inject(FeedbackService);
    private readonly router = inject(Router);
    private readonly transfers = inject(TransfersStore);

    private readonly state = computed(() => this.transfers.downloadOf(this.file().id));
    protected readonly item = computed(() => {
        const state = this.state();

        return state === 'ended' ? undefined : state;
    });

    protected readonly look = computed(() => {
        const status = this.item()?.status;

        return status ? LOOKS[status] : this.state() ? ENDED : START;
    });
    protected readonly percent = computed(() => {
        const { bytes = 0, size = 0 } = this.item() ?? {};

        return size ? Math.floor((bytes / size) * 100) : 0;
    });
    /** Something happens, and it can not be said how much is left */
    protected readonly busy = computed(() => {
        const status = this.item()?.status;

        return status === 'waiting' || status === 'finishing' || (status === 'working' && !this.percent());
    });
    /** From 0 to 1, only when there is something to measure */
    protected readonly line = computed(() =>
        this.item()?.status === 'working' && !this.busy() ? this.percent() / 100 : null,
    );

    protected press() {
        // The rest is seen, and done, next to it
        if (this.transfers.inPlace) {
            this.transfers.download(this.file());
            return;
        }

        const status = this.item()?.status;
        const see = () => void this.router.navigate(['/transfers']);

        // What is left has to be done there
        if (status === 'choosing' || status === 'done') {
            see();
        } else if (this.transfers.download(this.file())) {
            this.feedback.started('transfers.started', { name: this.file().name }, see, 'transfers.see');
        }
    }
}
