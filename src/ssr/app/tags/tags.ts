import { DecimalPipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';

import { TranslocoPipe } from '@jsverse/transloco';

import { LlButton, LlIconButton } from '@litline/design/button';
import { LlCheckbox } from '@litline/design/checkbox';
import { LlDialog } from '@litline/design/dialog';
import { LlIcon } from '@litline/design/icon';
import { LL_TABLE } from '@litline/design/table';
import { LlTag } from '@litline/design/tag';

import { FeedbackService } from '@common/services/feedback.service';

import { TagDialog } from '../library/components/tag-dialog/tag-dialog';
import { errorKey } from '../library/functions/error-key.function';
import { IColoredTag, LibraryStore } from '../library/library.store';

@Component({
    selector: 'app-tags',
    imports: [...LL_TABLE, DecimalPipe, LlButton, LlCheckbox, LlIcon, LlIconButton, LlTag, RouterLink, TranslocoPipe],
    templateUrl: './tags.html',
    styleUrl: './tags.scss',
})
export class Tags {
    private readonly dialog = inject(LlDialog);
    private readonly feedback = inject(FeedbackService);

    protected readonly library = inject(LibraryStore);
    protected readonly columns = ['select', 'name', 'files', 'folders', 'actions'];

    private readonly chosen = signal<ReadonlySet<number>>(new Set());
    /** Only the ones that are still there */
    protected readonly selected = computed(() => this.library.tags().filter(({ id }) => this.chosen().has(id)));
    /** In no file, and in no rule: what a folder leaves behind when its files are deleted */
    protected readonly unused = computed(() =>
        this.library.tags().filter(({ id, files }) => !files && !this.library.foldersWithTag(id).length),
    );

    protected isSelected({ id }: IColoredTag) {
        return this.chosen().has(id);
    }

    protected toggle({ id }: IColoredTag) {
        this.chosen.update((ids) => {
            const next = new Set(ids);

            if (!next.delete(id)) {
                next.add(id);
            }

            return next;
        });
    }

    protected toggleAll() {
        this.choose(this.selected().length === this.library.tags().length ? [] : this.library.tags());
    }

    protected choose(tags: IColoredTag[]) {
        this.chosen.set(new Set(tags.map(({ id }) => id)));
    }

    protected open(tag?: IColoredTag) {
        this.dialog.open(TagDialog, { data: { tag } });
    }

    protected async delete(tag: IColoredTag) {
        const folders = this.library.foldersWithTag(tag.id);

        if (folders.length) {
            this.feedback.refuse('tags.inUse', { names: folders.map(({ name }) => name).join(', ') });
        } else if (await this.feedback.confirm('tags.delete', { name: tag.name, count: tag.files })) {
            await this.feedback.attempt(() => this.library.deleteTag(tag.id), errorKey);
        }
    }

    /** The ones that a folder needs stay, and the rest do not have to wait for them */
    protected async deleteSelected() {
        const free = this.selected().filter(({ id }) => !this.library.foldersWithTag(id).length);
        const kept = this.selected().length - free.length;

        if (!free.length) {
            this.feedback.refuse('tags.allInUse');
        } else if (
            await this.feedback.confirm(kept ? 'tags.deleteSome' : 'tags.deleteMany', { count: free.length, kept })
        ) {
            await this.feedback.attempt(() => this.library.deleteTags(free.map(({ id }) => id)), errorKey);
        }
    }
}
