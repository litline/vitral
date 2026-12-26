import { DialogRef } from '@angular/cdk/dialog';
import { DatePipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';

import { TranslocoPipe } from '@jsverse/transloco';

import { LcButton } from '@xutyxd/lucernario/button';
import { LC_DIALOG, LC_DIALOG_DATA } from '@xutyxd/lucernario/dialog';
import { LcIcon } from '@xutyxd/lucernario/icon';
import { LcTag, LcTagSet } from '@xutyxd/lucernario/tag';

import { VitralFile } from '@package';

import { foldersOf } from '../../../../../rules/folders-of.function';

import { formatDuration } from '@common/functions/format-duration.function';
import { BytesPipe } from '@common/pipes/bytes.pipe';
import { FeedbackService } from '@common/services/feedback.service';

import { LibraryStore } from '../../../library/library.store';
import { TransfersStore } from '../../../transfers/transfers.store';

import { FilesStore } from '../../files.store';

/** Everything that is known of a file. It closes with `edit` when the user wants to change it */
@Component({
    selector: 'app-file-details',
    imports: [...LC_DIALOG, BytesPipe, DatePipe, LcButton, LcIcon, LcTag, LcTagSet, TranslocoPipe],
    templateUrl: './file-details.html',
    styleUrl: './file-details.scss',
})
export class FileDetails {
    protected readonly ref = inject<DialogRef<'edit'>>(DialogRef);
    protected readonly library = inject(LibraryStore);
    protected readonly transfers = inject(TransfersStore);
    protected readonly file = signal(inject<VitralFile>(LC_DIALOG_DATA));
    protected readonly working = signal(false);

    private readonly feedback = inject(FeedbackService);
    private readonly store = inject(FilesStore);

    protected readonly folders = computed(() => {
        const found = foldersOf(this.file().tagIds, this.library.folders());

        return this.library
            .folders()
            .filter(({ id }) => found.has(id))
            .map((folder) => this.library.pathText(folder));
    });
    /** What the file says about itself, in the order in which it is shown */
    protected readonly facts = computed(() => {
        const { camera, width, height, duration, title, artist, album, author, pages } = this.file().metadata;

        return Object.entries({
            title,
            artist,
            album,
            author,
            camera,
            dimensions: width && height ? `${width} × ${height}` : undefined,
            duration: duration === undefined ? undefined : formatDuration(duration),
            pages,
        }).flatMap(([key, value]) => (value ? [{ key, value }] : []));
    });

    protected download() {
        this.transfers.download(this.file());
        this.ref.close();
    }

    protected async removeLocation() {
        if (!(await this.feedback.confirm('details.location', { name: this.file().name }))) {
            return;
        }

        this.working.set(true);

        if (await this.feedback.attempt(() => this.store.removeLocation(this.file()))) {
            this.file.update((file) => ({ ...file, hasLocation: false }));
        }

        this.working.set(false);
    }
}
