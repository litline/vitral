import { DatePipe } from '@angular/common';
import { Component, computed, inject, input, output, signal } from '@angular/core';

import { TranslocoPipe } from '@jsverse/transloco';

import { LlButton, LlIconButton } from '@litline/design/button';
import { LlCheckbox } from '@litline/design/checkbox';
import { LlIcon } from '@litline/design/icon';
import { LL_TABLE } from '@litline/design/table';
import { LlTag, LlTagSet } from '@litline/design/tag';

import { VitralFile } from '@package';

import { fileIcon } from '@common/functions/file-icon.function';
import { BytesPipe } from '@common/pipes/bytes.pipe';
import { SessionStore } from '@common/stores/session.store';

import { LibraryStore } from '../../../library/library.store';

import { DownloadButton } from '../download-button/download-button';

/** Files with their tags. What is chosen can be changed at once */
@Component({
    selector: 'app-file-table',
    imports: [
        ...LL_TABLE,
        BytesPipe,
        DatePipe,
        DownloadButton,
        LlButton,
        LlCheckbox,
        LlIcon,
        LlIconButton,
        LlTag,
        LlTagSet,
        TranslocoPipe,
    ],
    templateUrl: './file-table.html',
    styleUrl: './file-table.scss',
})
export class FileTable {
    public readonly files = input.required<VitralFile[]>();
    /** There they can only go back, or be deleted for ever */
    public readonly trash = input(false);
    /** The one that is open */
    public readonly current = input<string>();

    /** Only one, to see what it is */
    public readonly opened = output<VitralFile>();
    public readonly edited = output<VitralFile[]>();
    public readonly shared = output<VitralFile[]>();
    public readonly trashed = output<VitralFile[]>();
    public readonly restored = output<VitralFile[]>();
    public readonly deleted = output<VitralFile>();

    private readonly session = inject(SessionStore);
    protected readonly library = inject(LibraryStore);
    protected readonly columns = ['select', 'name', 'date', 'size', 'actions'];
    protected readonly icon = fileIcon;
    protected readonly trackById = (_: number, { id }: VitralFile) => id;

    private readonly chosen = signal<ReadonlySet<string>>(new Set());
    /** Only what is still on the screen */
    protected readonly selected = computed(() => this.files().filter(({ id }) => this.chosen().has(id)));

    /** What is not prepared yet is not shared */
    protected readonly shareable = computed(
        () => this.session.me()?.canShare && this.selected().every(({ ready }) => ready),
    );

    protected isSelected({ id }: VitralFile) {
        return this.chosen().has(id);
    }

    protected toggle({ id }: VitralFile) {
        this.chosen.update((ids) => {
            const next = new Set(ids);

            if (!next.delete(id)) {
                next.add(id);
            }

            return next;
        });
    }

    protected toggleAll() {
        const all = this.selected().length === this.files().length;

        this.chosen.set(new Set(all ? [] : this.files().map(({ id }) => id)));
    }

    protected clear() {
        this.chosen.set(new Set());
    }
}
