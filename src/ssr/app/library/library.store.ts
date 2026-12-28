import { computed, inject, Injectable, LOCALE_ID, signal } from '@angular/core';

import { TranslocoService } from '@jsverse/transloco';

import { LlHue } from '@litline/design/core';

import { Folder, FolderCreate, FolderRule, FolderUpdate, Library, RuleItem, Tag, TagUpdate } from '@package';

import { ruleTags } from '../../../rules/named-folders.function';

import { CommonTokens } from '@common/common.tokens';
import { inLanes } from '@common/functions/in-lanes.function';
import { onceRendered } from '@common/functions/once-rendered.function';

import { ruleText } from './functions/rule-text.function';
import { Colored, tagHues } from './functions/tag-hues.function';

/** The most that the API takes in one request */
const BATCH = 1000;

/** As it is seen: `hue` is always there, and `chosen` only if somebody chose it */
export interface IColoredTag extends Tag {
    hue: LlHue;
    chosen?: LlHue;
}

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

    public readonly folders = computed(() => this.library().folders);
    public readonly tags = computed(() => {
        const hues = tagHues(this.loadedTags(), this.folders());

        return this.loadedTags().map((tag): IColoredTag => ({ ...tag, hue: hues.get(tag.id)!, chosen: tag.hue }));
    });
    public readonly counts = this.library.asReadonly();
    private readonly foldersByTag = computed(() => {
        const folders = new Map<number, Folder[]>();

        for (const folder of this.folders()) {
            for (const id of new Set(ruleTags(folder.rule))) {
                folders.set(id, [...(folders.get(id) ?? []), folder]);
            }
        }

        return folders;
    });

    public async load() {
        this.show(await this.bring());
    }

    /** Without showing it yet */
    public bring() {
        return this.first();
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
    public hue(item: RuleItem): LlHue {
        if ('tag' in item) {
            return this.tagsById().get(item.tag)?.hue ?? 'gray';
        }

        const first = this.folder(item.folder)?.rule.all[0]?.any[0];

        return first ? this.hue(first) : 'gray';
    }

    /** The colors that there will be with some more tags and folders */
    public huesWith(tags: Pick<Tag, 'id' | 'name'>[], folders: Colored[]) {
        return tagHues([...this.loadedTags(), ...tags], [...this.folders(), ...folders]);
    }

    /** What `ll-folder` draws */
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
        return this.foldersByTag().get(id) ?? [];
    }

    /** Without a color, it has the one of its folder */
    public async createTag(name: string, hue?: LlHue) {
        const tag = await this.api.tags.create({ name, ...(hue && { hue }) });

        this.loadedTags.update((tags) => [...tags, tag].sort((a, b) => a.name.localeCompare(b.name, this.locale)));

        return tag;
    }

    /** The ones that are not there are created. Returns the id of each name. `tell` is called with each one */
    public ensureTags(names: string[], tell = () => {}) {
        return inLanes(names, async (name) => {
            const known = this.tags().find((tag) => tag.name.toLowerCase() === name.toLowerCase());
            const { id } = known ?? (await this.createTag(name));

            tell();

            return id;
        });
    }

    /** `parent` is the position of one before. The ones that are there are used. `tell` is called with each one */
    public async ensureFolders(
        folders: { name: string; tagId: number; parent?: number }[],
        root: string | null,
        tell = () => {},
    ) {
        const ids: Promise<string>[] = [];
        const known = [...this.folders()];

        try {
            const create = async ({ name, tagId, parent }: (typeof folders)[number]) => {
                const parentId = parent === undefined ? root : await ids[parent];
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

                tell();

                return folder.id;
            };

            await inLanes(folders, (folder, index) => (ids[index] = create(folder)));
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

    public async deleteTags(ids: number[]) {
        try {
            for (let index = 0; index < ids.length; index += BATCH) {
                await this.api.tags.deleteMany(ids.slice(index, index + BATCH));
            }
        } finally {
            // Also when only some could be deleted
            await this.refresh();
        }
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

    public show({ tags, library }: { tags: Tag[]; library: Library }) {
        this.loadedTags.set(tags);
        this.library.set(library);
    }
}
