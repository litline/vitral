import { Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';

import { TranslocoPipe } from '@jsverse/transloco';

import { LcButton, LcIconButton } from '@xutyxd/lucernario/button';
import { LcDialog } from '@xutyxd/lucernario/dialog';
import { LcIcon } from '@xutyxd/lucernario/icon';
import { LC_TABLE } from '@xutyxd/lucernario/table';
import { LcTag } from '@xutyxd/lucernario/tag';

import { Tag } from '@package';

import { FeedbackService } from '@common/services/feedback.service';

import { TagDialog } from '../library/components/tag-dialog/tag-dialog';
import { errorKey } from '../library/functions/error-key.function';
import { LibraryStore } from '../library/library.store';

@Component({
    selector: 'app-tags',
    imports: [...LC_TABLE, LcButton, LcIcon, LcIconButton, LcTag, RouterLink, TranslocoPipe],
    templateUrl: './tags.html',
    styleUrl: './tags.scss',
})
export class Tags {
    private readonly dialog = inject(LcDialog);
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
