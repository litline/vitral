import { RuleItem } from '../package';

import { RuleFolder } from './rule-folder.type';

/** Folders of the same parent */
interface IChildren {
    /** By a tag they can not do without. One that accepts several is in each one of them */
    byTag: Map<number, RuleFolder[]>;
    /** No tag says that a file is out: only exclusions, or groups that name folders */
    rest: RuleFolder[];
}

const isTag = (item: RuleItem): item is { tag: number } => 'tag' in item;

/** Groups in which a file needs one of these tags, and nothing else can take their place */
const neededTags = ({ rule }: RuleFolder) =>
    rule.all.flatMap(({ any }) => (any.every(isTag) ? [[...new Set(any.map(({ tag }) => tag))]] : []));

/**
 * In which folders a file is, by its tags, for whoever asks about many files. There can be thousands of folders, and
 * looking at all of them for each file would stop the server: it only looks at the ones that some of its tags open.
 * `folder-condition.function.ts` says the same in SQL
 */
export function folderFinder(folders: RuleFolder[]): (tagIds: number[]) => Set<string> {
    const byId = new Map(folders.map((folder) => [folder.id, folder]));
    const needed = new Map(folders.map((folder) => [folder.id, neededTags(folder)]));
    /** Folders that need each tag: `music` opens many, and the name of an album only one */
    const uses = new Map<number, number>();
    const children = new Map<string | null, IChildren>();

    for (const tag of [...needed.values()].flat(2)) {
        uses.set(tag, (uses.get(tag) ?? 0) + 1);
    }

    const opened = (tags: number[]) => tags.reduce((sum, tag) => sum + uses.get(tag)!, 0);

    for (const folder of folders) {
        const place: IChildren = children.get(folder.parentId) ?? { byTag: new Map(), rest: [] };
        // The group that leaves more files out
        const [key] = needed.get(folder.id)!.sort((a, b) => opened(a) - opened(b));

        children.set(folder.parentId, place);

        for (const tag of key ?? []) {
            const same = place.byTag.get(tag) ?? [];

            same.push(folder);
            place.byTag.set(tag, same);
        }

        if (!key) {
            place.rest.push(folder);
        }
    }

    return (tagIds) => {
        const tags = new Set(tagIds);
        const known = new Map<string, boolean>();
        const found = new Set<string>();

        const meets = (item: RuleItem) => (isTag(item) ? tags.has(item.tag) : contains(item.folder));
        const contains = (id: string): boolean => {
            const before = known.get(id);

            if (before !== undefined) {
                return before;
            }

            const { parentId, rule } = byId.get(id)!;
            const result =
                (!parentId || contains(parentId)) &&
                rule.all.every(({ any }) => any.some(meets)) &&
                !rule.none.some(meets);

            known.set(id, result);

            return result;
        };
        /** A subfolder never adds anything: out of the parent, there is nothing to look for */
        const visit = (parentId: string | null) => {
            const { byTag, rest } = children.get(parentId) ?? {};

            for (const { id } of [...[...tags].flatMap((tag) => byTag?.get(tag) ?? []), ...(rest ?? [])]) {
                if (!found.has(id) && contains(id)) {
                    found.add(id);
                    visit(id);
                }
            }
        };

        visit(null);

        return found;
    };
}
