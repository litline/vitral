import { DialogRef } from '@angular/cdk/dialog';
import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';

import { TranslocoPipe } from '@jsverse/transloco';

import { LcAlert } from '@xutyxd/lucernario/alert';
import { LcButton } from '@xutyxd/lucernario/button';
import { LcOption } from '@xutyxd/lucernario/core';
import { LC_DIALOG, LC_DIALOG_DATA } from '@xutyxd/lucernario/dialog';
import { LcSheets } from '@xutyxd/lucernario/folder';
import { LC_FORM_FIELD_DIRECTIVES } from '@xutyxd/lucernario/form-field';
import { LcIcon } from '@xutyxd/lucernario/icon';
import { LcInput } from '@xutyxd/lucernario/input';
import { LcSelect } from '@xutyxd/lucernario/select';

import { Folder, FolderRule, RuleItem } from '@package';

import { dependents } from '../../../../../rules/named-folders.function';

import { errorKey } from '../../functions/error-key.function';
import { LibraryStore } from '../../library.store';
import { ItemPicker } from '../item-picker/item-picker';

export interface IFolderDialogData {
    /** Without it, it is a new one */
    folder?: Folder;
    parentId?: string | null;
}

const ROOT = '';

/** Name, place and rule of a folder. It closes with its id when it has saved */
@Component({
    selector: 'app-folder-dialog',
    imports: [
        ...LC_DIALOG,
        ...LC_FORM_FIELD_DIRECTIVES,
        FormsModule,
        ItemPicker,
        LcAlert,
        LcButton,
        LcIcon,
        LcInput,
        LcOption,
        LcSelect,
        LcSheets,
        TranslocoPipe,
    ],
    templateUrl: './folder-dialog.html',
    styleUrl: './folder-dialog.scss',
})
export class FolderDialog {
    protected readonly ref = inject<DialogRef<string>>(DialogRef);
    protected readonly library = inject(LibraryStore);
    protected readonly data = inject<IFolderDialogData>(LC_DIALOG_DATA);

    protected readonly name = signal(this.data.folder?.name ?? '');
    protected readonly parentId = signal<string>(this.data.folder?.parentId ?? this.data.parentId ?? ROOT);
    protected readonly groups = signal<RuleItem[][]>(
        this.data.folder?.rule.all.length ? this.data.folder.rule.all.map(({ any }) => any) : [[]],
    );
    protected readonly none = signal<RuleItem[]>(this.data.folder?.rule.none ?? []);
    protected readonly failure = signal('');
    protected readonly saving = signal(false);

    protected readonly rule = computed<FolderRule>(() => ({
        all: this.groups()
            .filter((any) => any.length)
            .map((any) => ({ any })),
        none: this.none(),
    }));
    protected readonly valid = computed(() => !!(this.rule().all.length || this.rule().none.length));
    protected readonly drawing = computed(() => this.library.drawing(this.rule()));
    /** The ones that need this folder can not be where it is, nor in its rule */
    protected readonly folders = computed(() => {
        const folders = this.library.folders();
        const busy = this.data.folder ? dependents(this.data.folder.id, folders) : new Set<string>();

        return folders
            .filter(({ id }) => !busy.has(id))
            .sort((a, b) => this.library.pathText(a).localeCompare(this.library.pathText(b)));
    });

    protected change(index: number, items: RuleItem[]) {
        this.groups.update((groups) => groups.map((group, position) => (position === index ? items : group)));
    }

    protected add() {
        this.groups.update((groups) => [...groups, []]);
    }

    protected remove(index: number) {
        this.groups.update((groups) => groups.filter((_, position) => position !== index));
    }

    protected async save() {
        const folder = { name: this.name(), parentId: this.parentId() || null, rule: this.rule() };

        this.saving.set(true);
        this.failure.set('');

        try {
            const id = this.data.folder
                ? await this.library.updateFolder(this.data.folder.id, folder)
                : await this.library.createFolder(folder);

            this.ref.close(id);
        } catch (error) {
            this.failure.set(errorKey(error));
            this.saving.set(false);
        }
    }
}
