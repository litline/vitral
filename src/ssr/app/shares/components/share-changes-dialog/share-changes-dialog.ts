import { DialogRef } from '@angular/cdk/dialog';
import { afterNextRender, Component, computed, inject, signal } from '@angular/core';

import { TranslocoPipe } from '@jsverse/transloco';

import { LlAlert } from '@litline/design/alert';
import { LlButton } from '@litline/design/button';
import { LlCheckbox } from '@litline/design/checkbox';
import { LL_DIALOG, LL_DIALOG_DATA } from '@litline/design/dialog';
import { LlProgressBar } from '@litline/design/progress-bar';

import { Share, ShareChanges } from '@package';

import { shareError } from '../../functions/share-error.function';
import { FileChange, SharesStore } from '../../shares.store';
import { ShareFileList } from '../share-file-list/share-file-list';

const NONE: ReadonlySet<string> = new Set();

/** What changed in the folder of a link since it was created. Nothing changes in the link until its owner says so */
@Component({
    selector: 'app-share-changes-dialog',
    imports: [...LL_DIALOG, LlAlert, LlButton, LlCheckbox, LlProgressBar, ShareFileList, TranslocoPipe],
    templateUrl: './share-changes-dialog.html',
    styleUrl: './share-changes-dialog.scss',
})
export class ShareChangesDialog {
    protected readonly ref = inject<DialogRef<void>>(DialogRef);
    protected readonly share = inject<{ share: Share }>(LL_DIALOG_DATA).share;
    protected readonly failure = signal('');
    protected readonly working = signal<FileChange | 'dismiss' | undefined>(undefined);
    protected readonly changes = signal<ShareChanges | undefined>(undefined);
    protected readonly arrived = signal(NONE);
    protected readonly left = signal(NONE);
    protected readonly withoutLocation = signal(true);
    protected readonly cleaned = signal(0);
    /** Of the chosen ones, the ones that say where they were made */
    protected readonly located = computed(() => this.changes()?.located.filter((id) => this.arrived().has(id)) ?? []);

    private readonly store = inject(SharesStore);

    constructor() {
        afterNextRender(() => this.look().catch((error) => this.failure.set(shareError(error))));
    }

    protected add() {
        return this.decide('add', async () => {
            // Before they are in the link: nobody can download them with it
            if (this.withoutLocation()) {
                this.cleaned.set(0);
                await this.store.removeLocations(this.located(), () => this.cleaned.update((count) => count + 1));
            }

            await this.store.updateFiles(this.share, 'add', [...this.arrived()]);
        });
    }

    /** They are not offered again */
    protected dismiss() {
        return this.decide('dismiss', () => this.store.updateFiles(this.share, 'remove', [...this.arrived()]));
    }

    protected settle(change: 'remove' | 'keep') {
        return this.decide(change, () => this.store.updateFiles(this.share, change, [...this.left()]));
    }

    private async decide(change: FileChange | 'dismiss', work: () => Promise<void>) {
        this.working.set(change);
        this.failure.set('');

        try {
            await work();
        } catch (error) {
            this.failure.set(shareError(error));
        }

        // Also when it failed: some may have changed before
        await this.look().catch((error) => this.failure.set(shareError(error)));
        this.working.set(undefined);

        if (!this.failure() && !this.changes()?.arrived.length && !this.changes()?.left.length) {
            this.ref.close();
        }
    }

    private async look() {
        const changes = await this.store.changesOf(this.share);
        const still = (ids: ReadonlySet<string>, files: { id: string }[]) =>
            new Set(files.flatMap(({ id }) => (ids.has(id) ? id : [])));

        this.changes.set(changes);
        this.arrived.update((ids) => still(ids, changes.arrived));
        this.left.update((ids) => still(ids, changes.left));
    }
}
