import { DialogRef } from '@angular/cdk/dialog';
import { Component, computed, inject, LOCALE_ID, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';

import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';

import { LcAlert } from '@xutyxd/lucernario/alert';
import { LcButton } from '@xutyxd/lucernario/button';
import { LcCheckbox } from '@xutyxd/lucernario/checkbox';
import { lcHueOf } from '@xutyxd/lucernario/core';
import { LC_DIALOG, LC_DIALOG_DATA } from '@xutyxd/lucernario/dialog';
import { LC_FORM_FIELD_DIRECTIVES } from '@xutyxd/lucernario/form-field';
import { LcInput } from '@xutyxd/lucernario/input';
import { LcSlideToggle } from '@xutyxd/lucernario/slide-toggle';
import { LcTag, LcTagSet } from '@xutyxd/lucernario/tag';

import { Folder, RuleItem, VitralFile } from '@package';

import { foldersOf } from '../../../../../rules/folders-of.function';
import { UploadTransfer } from '../../../../../transfer/browser/upload-transfer.class';

import { SessionStore } from '@common/stores/session.store';

import { ItemPicker } from '../../../library/components/item-picker/item-picker';
import { LibraryStore } from '../../../library/library.store';

import { TransfersStore } from '../../../transfers/transfers.store';

import { FileChanges, FilesStore } from '../../files.store';
import { planFolders } from '../../functions/plan-folders.function';
import { suggestTags, tagKey } from '../../functions/suggest-tags.function';

export interface IFileDialogData {
    files?: VitralFile[];
    /** They are being uploaded: the API may not know them yet */
    transfers?: UploadTransfer[];
    /** Only offered */
    tagIds?: number[];
    /** Where the user is */
    folder?: Folder;
}

/** Files that will have the same tags */
interface IGroup {
    files: VitralFile[];
    transfers: UploadTransfer[];
    keys: string[];
}

/**
 * Name, description and tags of a file. With many, only the tags. What is new comes with tags that are only offered:
 * nothing is created until it is saved. It closes with `true` when it has
 * saved
 */
@Component({
    selector: 'app-file-dialog',
    imports: [
        ...LC_DIALOG,
        ...LC_FORM_FIELD_DIRECTIVES,
        FormsModule,
        ItemPicker,
        LcAlert,
        LcButton,
        LcCheckbox,
        LcInput,
        LcSlideToggle,
        LcTag,
        LcTagSet,
        TranslocoPipe,
    ],
    templateUrl: './file-dialog.html',
    styles: `
        .file-dialog__some,
        .file-dialog__option {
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
    private readonly transfersStore = inject(TransfersStore);
    private readonly session = inject(SessionStore);
    private readonly transloco = inject(TranslocoService);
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

    /** Only what has not been prepared. The rest already has what the user wanted */
    private readonly drafts = this.files.filter(({ ready }) => !ready);
    private readonly kinds = {
        photo: this.transloco.translate<string>('kinds.photo'),
        video: this.transloco.translate<string>('kinds.video'),
        music: this.transloco.translate<string>('kinds.music'),
        document: this.transloco.translate<string>('kinds.document'),
    };
    private readonly removed = signal<ReadonlySet<string>>(new Set());

    /** Files that have not said yet what they are */
    protected readonly unread = computed(() => {
        this.transfersStore.found();

        return this.transfers.filter(({ looked }) => !looked).length;
    });
    private readonly offered = computed(() => {
        this.transfersStore.found();

        return suggestTags(
            [
                ...this.drafts,
                ...this.transfers.map(({ name, type, path, found }) => ({
                    name,
                    type,
                    path,
                    metadata: found?.metadata ?? {},
                })),
            ],
            this.kinds,
        );
    });
    private readonly idByKey = computed(() => new Map(this.library.tags().map(({ id, name }) => [tagKey(name), id])));
    /** With how many files each one is for */
    protected readonly suggestions = computed(() => {
        const { names, of } = this.offered();
        const counts = new Map<string, number>();

        of.flat().forEach((key) => counts.set(key, (counts.get(key) ?? 0) + 1));

        return [...names]
            .filter(([key]) => !this.removed().has(key) && !this.tagIds().includes(this.idByKey().get(key) ?? 0))
            .map(([key, name]) => {
                const tag = this.library.tagsOf([this.idByKey().get(key) ?? 0])[0];
                const count = counts.get(key)!;

                return {
                    key,
                    name: tag?.name ?? name,
                    hue: tag?.hue ?? lcHueOf(name),
                    count: count < this.count ? count : 0,
                };
            });
    });
    protected readonly ignored = computed(() => this.offered().ignored);
    private readonly groups = computed(() => {
        const { of } = this.offered();
        const groups = new Map<string, IGroup>();
        const put = (keys: string[], add: (group: IGroup) => void) => {
            const wanted = keys.filter((key) => !this.removed().has(key));
            const place = wanted.join('/');

            if (!groups.has(place)) {
                groups.set(place, { files: [], transfers: [], keys: wanted });
            }

            add(groups.get(place)!);
        };

        this.files.filter(({ ready }) => ready).forEach((file) => put([], ({ files }) => files.push(file)));
        this.drafts.forEach((file, index) => put(of[index], ({ files }) => files.push(file)));
        this.transfers.forEach((transfer, index) =>
            put(of[this.drafts.length + index], ({ transfers }) => transfers.push(transfer)),
        );

        return [...groups.values()];
    });

    protected readonly withFolders = signal(false);
    protected readonly planned = computed(() =>
        planFolders(
            [...this.drafts, ...this.transfers].map(({ path }) => path),
            (key) => !this.removed().has(key) && this.offered().names.has(key),
        ),
    );
    protected readonly plannedNames = computed(() => this.list.format(this.planned().map(({ name }) => name)));

    /** Files that say where they were made */
    protected readonly located = computed(() => {
        this.transfersStore.found();

        return this.transfers.filter(({ found, removeLocation }) => {
            return found?.location.length && removeLocation === undefined;
        }).length;
    });
    protected readonly removeLocation = signal(!!this.session.me()?.removeLocation);

    /** What the change of tags will do, before saving it */
    protected readonly result = computed(() => {
        const folders = this.library.folders();
        const { addTags, removeTags } = this.changes();
        const enter = new Set<string>();
        const leave = new Set<string>();
        let unclassified = !!this.count && !(this.withFolders() && this.planned().length);

        for (const { files, transfers, keys } of this.groups()) {
            const suggested = keys.flatMap((key) => this.idByKey().get(key) ?? []);

            for (const { tagIds, ready } of [
                ...files,
                ...(transfers.length ? [{ tagIds: [] as number[], ready: false }] : []),
            ]) {
                // Until it is prepared, it is in none
                const before = ready ? foldersOf(tagIds, folders) : new Set<string>();
                const after = foldersOf(
                    [...tagIds.filter((id) => !removeTags.includes(id)), ...addTags, ...suggested],
                    folders,
                );

                after.forEach((id) => !before.has(id) && enter.add(id));
                before.forEach((id) => !after.has(id) && leave.add(id));
                unclassified &&= !after.size;
            }
        }

        return { enter: this.names(enter), leave: this.names(leave), unclassified };
    });

    protected dropSome(id: number) {
        this.some.update((ids) => ids.filter((one) => one !== id));
    }

    protected dropSuggestion(key: string) {
        this.removed.update((keys) => new Set([...keys, key]));
    }

    protected async save() {
        const { addTags, removeTags } = this.changes();
        const texts = this.single && { name: this.name(), description: this.description() };

        this.saving.set(true);
        this.failed.set(false);

        try {
            // They would be others when the first ones are created
            const [groups, planned] = [this.groups(), this.withFolders() ? this.planned() : []];
            const ids = await this.createTags([
                ...groups.flatMap(({ keys }) => keys),
                ...planned.map(({ tag }) => tag),
            ]);

            if (planned.length) {
                await this.library.ensureFolders(
                    planned.map(({ name, tag, parent }) => ({ name, parent, tagId: ids.get(tag)! })),
                    this.root(),
                );
            }

            const all = groups.map(({ files, transfers, keys }) => {
                const tags = keys.map((key) => ids.get(key)!);

                return { files, transfers, tags: [...new Set([...addTags, ...tags])] };
            });

            if (this.uploading) {
                all.forEach(({ transfers, tags }) => this.store.prepare(transfers, { ...texts, tagIds: tags }));
                this.transfersStore.decide(this.transfers, this.removeLocation());
            } else {
                await this.store.update(
                    all.map(({ files, tags }) => ({
                        files,
                        changes: { ...texts, addTags: tags, removeTags } satisfies FileChanges,
                    })),
                );
            }

            this.ref.close(true);
        } catch {
            this.failed.set(true);
            this.saving.set(false);
        }
    }

    private async createTags(keys: string[]) {
        const { names } = this.offered();
        const wanted = [...names.keys()].filter((key) => keys.includes(key));
        const ids = await this.library.ensureTags(wanted.map((key) => names.get(key)!));

        return new Map(wanted.map((key, index) => [key, ids[index]]));
    }

    /** Inside of the folder where the user is, if what is uploaded will be there */
    private root() {
        const { folder } = this.data;

        return folder && foldersOf(this.tagIds(), this.library.folders()).has(folder.id) ? folder.id : null;
    }

    private names(ids: Set<string>) {
        return this.list.format([...ids].map((id) => this.library.folder(id)!.name));
    }
}
