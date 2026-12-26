import { Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';

import { TranslocoPipe } from '@jsverse/transloco';

import { LlButton, LlIconButton } from '@litline/design/button';
import { LlDialog } from '@litline/design/dialog';
import { LlIcon } from '@litline/design/icon';
import { LL_TABLE } from '@litline/design/table';
import { LlTag } from '@litline/design/tag';

import { Tag } from '@package';

import { FeedbackService } from '@common/services/feedback.service';

import { TagDialog } from '../library/components/tag-dialog/tag-dialog';
import { errorKey } from '../library/functions/error-key.function';
import { LibraryStore } from '../library/library.store';

@Component({
    selector: 'app-tags',
    imports: [...LL_TABLE, LlButton, LlIcon, LlIconButton, LlTag, RouterLink, TranslocoPipe],
    templateUrl: './tags.html',
    styleUrl: './tags.scss',
})
export class Tags {
    private readonly dialog = inject(LlDialog);
    private readonly feedback = inject(FeedbackService);

    protected readonly library = inject(LibraryStore);
    protected readonly columns = ['name', 'files', 'folders', 'actions'];

    protected open(tag?: Tag) {
        this.dialog.open(TagDialog, { data: { tag } });
    }

    protected async delete(tag: Tag) {
        const folders = this.library.foldersWithTag(tag.id);

        if (folders.length) {
            this.feedback.refuse('tags.inUse', { names: folders.map(({ name }) => name).join(', ') });
        } else if (await this.feedback.confirm('tags.delete', { name: tag.name, count: tag.files })) {
            await this.feedback.attempt(() => this.library.deleteTag(tag.id), errorKey);
        }
    }
}
