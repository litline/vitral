import { computed, inject, Injectable, LOCALE_ID, signal } from '@angular/core';

import { TranslocoService } from '@jsverse/transloco';

import { LcHue, lcHueOf } from '@xutyxd/lucernario/core';

import { Folder, FolderCreate, FolderRule, FolderUpdate, Library, RuleItem, Tag, TagUpdate } from '@package';

import { ruleTags } from '../../../rules/named-folders.function';

import { CommonTokens } from '@common/common.tokens';
import { onceRendered } from '@common/functions/once-rendered.function';

import { ruleText } from './functions/rule-text.function';

/** Tags and folders of the user: everything that is needed to know where a file is */
@Injectable({ providedIn: 'root' })
export class LibraryStore {
    private readonly api = inject(CommonTokens.API);
    private readonly transloco = inject(TranslocoService);
    private readonly locale = inject(LOCALE_ID);

    private readonly loadedTags = signal<Tag[]>([]);
    private readonly library = signal<Library>({ folders: [], unclassified: 0, drafts: 0, trash: 0 });
    private readonly first = onceRendered('LIBRARY', () => this.ask());

    private readonly tagsById = computed(() => new Map(this.tags().map((tag) => [tag.id, tag])));
    private readonly foldersById = computed(() => new Map(this.folders().map((folder) => [folder.id, folder])));

    public readonly tags = this.loadedTags.asReadonly();
    public readonly folders = computed(() => this.library().folders);
    public readonly counts = this.library.asReadonly();

    public async load() {
        this.show(await this.first());
    }

    /** The counts change with every file */
    public async refresh() {
        this.show(await this.ask());
    }

    public tagsOf(ids: number[]) {
        return ids
            .flatMap((id) => this.tagsById().get(id) ?? [])
            .sort((a, b) => a.name.localeCompare(b.name, this.locale));
    }

    public folder(id: string | null | undefined) {
        return id ? this.foldersById().get(id) : undefined;
    }

    public children(parentId: string | null) {
        return this.folders().filter((folder) => folder.parentId === parentId);
    }

    /** From the root, with itself */
    public path(folder: Folder): Folder[] {
        const parent = this.folder(folder.parentId);

        return [...(parent ? this.path(parent) : []), folder];
    }

    /** `Fotos / Viajes`: two folders can have the same name in different places */
    public pathText(folder: Folder) {
        return this.path(folder)
            .map(({ name }) => name)
            .join(' / ');
    }

    public name(item: RuleItem) {
        return ('tag' in item ? this.tagsById().get(item.tag)?.name : this.folder(item.folder)?.name) ?? '?';
    }

    /** A folder is seen with the first color of its rule */
    public hue(item: RuleItem): LcHue {
        if ('tag' in item) {
            return this.tagsById().get(item.tag)?.hue ?? 'mist';
        }

        const first = this.folder(item.folder)?.rule.all[0]?.any[0];

        return first ? this.hue(first) : 'mist';
    }

    /** What `lc-folder` draws */
    public drawing({ all, none }: FolderRule) {
        return {
            all: all.map(({ any }) => any.map((item) => this.hue(item))),
            none: none.map((item) => this.hue(item)),
        };
    }

    /** The rule in words */
    public describe(rule: FolderRule) {
        const { all, none } = ruleText(rule, (item) => this.name(item), this.locale);

        if (!none) {
            return all;
        }

        return this.transloco.translate(all ? 'folders.rule.except' : 'folders.rule.everything_except', { all, none });
    }

    /**
     * Tags that a file needs to be in a folder, when there is no doubt: the ones that are alone in their condition. They
     * are only offered
     */
    public tagsFor(folder: Folder): number[] {
        const alone = this.path(folder).flatMap(({ rule }) => rule.all.filter(({ any }) => any.length === 1));

        return [...new Set(ruleTags({ all: alone, none: [] }))];
    }

    public foldersWithTag(id: number) {
        return this.folders().filter(({ rule }) => ruleTags(rule).includes(id));
    }

    public async createTag(name: string, hue: LcHue = lcHueOf(name)) {
        const tag = await this.api.tags.create({ name, hue });

        this.loadedTags.update((tags) => [...tags, tag].sort((a, b) => a.name.localeCompare(b.name, this.locale)));

        return tag;
    }

    /** The ones that are not there are created. Returns the id of each name */
    public async ensureTags(names: string[]) {
        const ids: number[] = [];

        for (const name of names) {
            const known = this.tags().find((tag) => tag.name.toLowerCase() === name.toLowerCase());

            ids.push((known ?? (await this.createTag(name))).id);
        }

        return ids;
    }

    /** From the first to the last: `parent` is the position of one before. The ones that are there are used */
    public async ensureFolders(folders: { name: string; tagId: number; parent?: number }[], root: string | null) {
        const ids: string[] = [];
        const known = [...this.folders()];

        try {
            for (const { name, tagId, parent } of folders) {
                const parentId = parent === undefined ? root : ids[parent];
                const same = known.find(
                    (folder) => folder.parentId === parentId && folder.name.toLowerCase() === name.toLowerCase(),
                );
                const folder =
                    same ??
                    (await this.api.folders.create({
                        name,
                        parentId,
                        rule: { all: [{ any: [{ tag: tagId }] }], none: [] },
                    }));

                ids.push(folder.id);
            }
        } finally {
            // Also when only some could be created
            await this.refresh();
        }
    }

    public async updateTag(id: number, changes: TagUpdate) {
        await this.api.tags.update(id, changes);
        await this.refresh();
    }

    public async deleteTag(id: number) {
        await this.api.tags.delete(id);
        await this.refresh();
    }

    public async createFolder(folder: FolderCreate) {
        const { id } = await this.api.folders.create(folder);
        await this.refresh();

        return id;
    }

    public async updateFolder(id: string, changes: FolderUpdate) {
        await this.api.folders.update(id, changes);
        await this.refresh();

        return id;
    }

    public async deleteFolder(id: string) {
        await this.api.folders.delete(id);
        await this.refresh();
    }

    private async ask() {
        const [tags, library] = await Promise.all([this.api.tags.list(), this.api.folders.list()]);

        return { tags, library };
    }

    private show({ tags, library }: { tags: Tag[]; library: Library }) {
        this.loadedTags.set(tags);
        this.library.set(library);
    }
}
