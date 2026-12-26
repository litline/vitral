import { DialogRef } from '@angular/cdk/dialog';
import { Component, computed, inject, LOCALE_ID, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';

import { TranslocoPipe } from '@jsverse/transloco';

import { LcAlert } from '@xutyxd/lucernario/alert';
import { LcButton } from '@xutyxd/lucernario/button';
import { LC_DIALOG, LC_DIALOG_DATA } from '@xutyxd/lucernario/dialog';
import { LC_FORM_FIELD_DIRECTIVES } from '@xutyxd/lucernario/form-field';
import { LcInput } from '@xutyxd/lucernario/input';
import { LcTag, LcTagSet } from '@xutyxd/lucernario/tag';

import { RuleItem, VitralFile } from '@package';

import { foldersOf } from '../../../../../rules/folders-of.function';
import { UploadTransfer } from '../../../../../transfer/browser/upload-transfer.class';

import { ItemPicker } from '../../../library/components/item-picker/item-picker';
import { LibraryStore } from '../../../library/library.store';

import { FileChanges, FilesStore } from '../../files.store';

export interface IFileDialogData {
    files?: VitralFile[];
    /** They are being uploaded: the API may not know them yet */
    transfers?: UploadTransfer[];
    /** Only offered */
    tagIds?: number[];
}

/** Name, description and tags of a file. With many, only the tags. It closes with `true` when it has saved */
@Component({
    selector: 'app-file-dialog',
    imports: [
        ...LC_DIALOG,
        ...LC_FORM_FIELD_DIRECTIVES,
        FormsModule,
        ItemPicker,
        LcAlert,
        LcButton,
        LcInput,
        LcTag,
        LcTagSet,
        TranslocoPipe,
    ],
    templateUrl: './file-dialog.html',
    styles: `
        .file-dialog__some {
            display: grid;
            gap: 6px;
        }
        p {
            margin: 0;
        }
    `,
})
export class FileDialog {
    protected readonly ref = inject<DialogRef<boolean>>(DialogRef);
    protected readonly library = inject(LibraryStore);
    protected readonly failed = signal(false);
    protected readonly saving = signal(false);

    private readonly data = inject<IFileDialogData>(LC_DIALOG_DATA);
    private readonly store = inject(FilesStore);
    private readonly list = new Intl.ListFormat(inject(LOCALE_ID));

    private readonly files = this.data.files ?? [];
    private readonly transfers = this.data.transfers ?? [];
    /** The tags that all of them have. The ones of only some go apart */
    private readonly common = (this.files[0]?.tagIds ?? []).filter((id) =>
        this.files.every(({ tagIds }) => tagIds.includes(id)),
    );

    protected readonly count = this.files.length + this.transfers.length;
    protected readonly single: { name: string; description?: string } | undefined =
        this.count === 1 ? (this.files[0] ?? this.transfers[0]) : undefined;
    protected readonly uploading = !!this.transfers.length;
    protected readonly name = signal(this.single?.name ?? '');
    protected readonly description = signal(this.single?.description ?? '');
    protected readonly items = signal<RuleItem[]>(
        this.library.tagsOf([...new Set([...this.common, ...(this.data.tagIds ?? [])])]).map(({ id }) => ({ tag: id })),
    );
    protected readonly some = signal(
        [...new Set(this.files.flatMap(({ tagIds }) => tagIds))].filter((id) => !this.common.includes(id)),
    );

    private readonly before = this.some();
    private readonly tagIds = computed(() => this.items().flatMap((item) => ('tag' in item ? item.tag : [])));
    private readonly changes = computed(() => {
        const tags = this.tagIds();

        return {
            addTags: tags.filter((id) => !this.common.includes(id)),
            removeTags: [
                ...this.common.filter((id) => !tags.includes(id)),
                // Whoever added it to all of them does not want to remove it
                ...this.before.filter((id) => !this.some().includes(id) && !tags.includes(id)),
            ],
        };
    });

    /** What the change of tags will do, before saving it */
    protected readonly result = computed(() => {
        const folders = this.library.folders();
        const { addTags, removeTags } = this.changes();
        const enter = new Set<string>();
        const leave = new Set<string>();
        let unclassified = !!this.count;

        for (const { tagIds, ready } of [
            ...this.files,
            ...(this.uploading ? [{ tagIds: [] as number[], ready: false }] : []),
        ]) {
            // Until it is prepared, it is in none
            const before = ready ? foldersOf(tagIds, folders) : new Set<string>();
            const after = foldersOf([...tagIds.filter((id) => !removeTags.includes(id)), ...addTags], folders);

            after.forEach((id) => !before.has(id) && enter.add(id));
            before.forEach((id) => !after.has(id) && leave.add(id));
            unclassified &&= !after.size;
        }

        return { enter: this.names(enter), leave: this.names(leave), unclassified };
    });

    protected dropSome(id: number) {
        this.some.update((ids) => ids.filter((one) => one !== id));
    }

    protected async save() {
        const changes: FileChanges = {
            ...this.changes(),
            ...(this.single && { name: this.name(), description: this.description() }),
        };

        this.saving.set(true);
        this.failed.set(false);

        try {
            if (this.uploading) {
                this.store.prepare(this.transfers, changes);
            } else {
                await this.store.update(this.files, changes);
            }

            this.ref.close(true);
        } catch {
            this.failed.set(true);
            this.saving.set(false);
        }
    }

    private names(ids: Set<string>) {
        return this.list.format([...ids].map((id) => this.library.folder(id)!.name));
    }
}
