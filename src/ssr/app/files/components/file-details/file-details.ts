import { DatePipe } from '@angular/common';
import {
    afterNextRender,
    afterRenderEffect,
    Component,
    computed,
    ElementRef,
    inject,
    input,
    output,
    signal,
} from '@angular/core';
import { RouterLink } from '@angular/router';

import { TranslocoPipe } from '@jsverse/transloco';

import { LlButton, LlIconButton } from '@litline/design/button';
import { LlIcon } from '@litline/design/icon';
import { LlTag, LlTagSet } from '@litline/design/tag';

import { Share, VitralFile } from '@package';

import { foldersOf } from '../../../../../rules/folders-of.function';

import { fileIcon } from '@common/functions/file-icon.function';
import { formatDuration } from '@common/functions/format-duration.function';
import { BytesPipe } from '@common/pipes/bytes.pipe';
import { FeedbackService } from '@common/services/feedback.service';
import { SessionStore } from '@common/stores/session.store';

import { LibraryStore } from '../../../library/library.store';
import { SharesStore } from '../../../shares/shares.store';

import { FilesStore } from '../../files.store';

import { DownloadButton } from '../download-button/download-button';

/** Everything that is known of a file, next to the list where it is */
@Component({
    selector: 'app-file-details',
    imports: [
        BytesPipe,
        DatePipe,
        DownloadButton,
        LlButton,
        LlIcon,
        LlIconButton,
        LlTag,
        LlTagSet,
        RouterLink,
        TranslocoPipe,
    ],
    templateUrl: './file-details.html',
    styleUrl: './file-details.scss',
    host: { role: 'complementary', tabindex: '-1', '[attr.aria-label]': 'file().name' },
})
export class FileDetails {
    public readonly file = input.required<VitralFile>();
    /** Whether there is something before and after it in the list */
    public readonly previous = input(false);
    public readonly next = input(false);

    public readonly closed = output<void>();
    public readonly moved = output<'previous' | 'next'>();
    public readonly edited = output<void>();
    public readonly shared = output<void>();
    public readonly trashed = output<void>();

    protected readonly library = inject(LibraryStore);
    protected readonly session = inject(SessionStore);
    /** The ones that have this file */
    protected readonly links = signal<Share[]>([]);
    protected readonly working = signal(false);
    protected readonly icon = fileIcon;

    private readonly feedback = inject(FeedbackService);
    private readonly shares = inject(SharesStore);
    private readonly store = inject(FilesStore);

    protected readonly folders = computed(() => {
        const found = foldersOf(this.file().tagIds, this.library.folders());

        return this.library.folders().filter(({ id }) => found.has(id));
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

    constructor() {
        const { nativeElement } = inject<ElementRef<HTMLElement>>(ElementRef);

        // For the keyboard: the arrows and Escape are for it from now on
        afterNextRender(() => nativeElement.focus({ preventScroll: true }));
        // Only in the browser: the rest does not wait for it
        afterRenderEffect(() => {
            this.shares.version();
            void this.findLinks(this.file().id);
        });
    }

    private async findLinks(id: string) {
        const links = await this.shares.withFile(id).catch(() => []);

        // It may be another one by now
        if (this.file().id === id) {
            this.links.set(links);
        }
    }

    protected async removeLocation() {
        if (!(await this.feedback.confirm('details.location', { name: this.file().name }))) {
            return;
        }

        this.working.set(true);
        await this.feedback.attempt(() => this.store.removeLocation(this.file()));
        this.working.set(false);
    }
}
