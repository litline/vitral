import { DialogRef } from '@angular/cdk/dialog';
import { afterNextRender, Component, inject, signal } from '@angular/core';

import { TranslocoPipe } from '@jsverse/transloco';

import { LlAlert } from '@litline/design/alert';
import { LlButton } from '@litline/design/button';
import { LL_DIALOG, LL_DIALOG_DATA } from '@litline/design/dialog';
import { LlProgressBar } from '@litline/design/progress-bar';

import { Share, ShareFile } from '@package';

import { SharesStore } from '../../shares.store';
import { ShareFileList } from '../share-file-list/share-file-list';

/** What is seen in a link, to take something out */
@Component({
    selector: 'app-share-files-dialog',
    imports: [...LL_DIALOG, LlAlert, LlButton, LlProgressBar, ShareFileList, TranslocoPipe],
    template: `
        <ll-dialog-header>
            <h2 llDialogTitle class="vitral-break">{{ share.title }}</h2>
        </ll-dialog-header>
        <ll-dialog-content>
            @if (failed()) {
                <ll-alert color="error" icon="error">{{ 'error' | transloco }}</ll-alert>
            }
            <p class="ll-body-md vitral-muted">{{ 'shares.files.text' | transloco }}</p>
            @if (files(); as files) {
                <app-share-file-list [files]="files" [(chosen)]="chosen" />
            } @else if (!failed()) {
                <ll-progress-bar mode="indeterminate" [attr.aria-label]="'ll.loading' | transloco" />
            }
        </ll-dialog-content>
        <ll-dialog-actions>
            <button ll-button="text" type="button" (click)="ref.close()">{{ 'details.close' | transloco }}</button>
            <button
                ll-button="filled"
                type="button"
                [disabled]="!chosen().size"
                [loading]="working()"
                (click)="remove()"
            >
                {{ 'shares.files.remove' | transloco: { count: chosen().size } }}
            </button>
        </ll-dialog-actions>
    `,
    styles: `
        p {
            margin: 0;
        }
    `,
})
export class ShareFilesDialog {
    protected readonly ref = inject<DialogRef<void>>(DialogRef);
    protected readonly share = inject<{ share: Share }>(LL_DIALOG_DATA).share;
    protected readonly failed = signal(false);
    protected readonly working = signal(false);
    protected readonly files = signal<ShareFile[] | undefined>(undefined);
    protected readonly chosen = signal<ReadonlySet<string>>(new Set());

    private readonly store = inject(SharesStore);

    constructor() {
        afterNextRender(async () => {
            try {
                this.files.set(await this.store.filesOf(this.share));
            } catch {
                this.failed.set(true);
            }
        });
    }

    protected async remove() {
        this.working.set(true);
        this.failed.set(false);

        try {
            await this.store.updateFiles(this.share, 'remove', [...this.chosen()]);
            this.ref.close();
        } catch {
            this.failed.set(true);
            this.working.set(false);
        }
    }
}
