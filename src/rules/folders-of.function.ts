import { RuleItem } from '../package';

import { RuleFolder } from './rule-folder.type';

/**
 * In which folders a file with these tags is. The server counts with it, and the browser knows what a change of tags
 * will do before saving it. `folder-condition.function.ts` says the same in SQL
 */
export function foldersOf(tagIds: number[], folders: RuleFolder[]): Set<string> {
    const tags = new Set(tagIds);
    const byId = new Map(folders.map((folder) => [folder.id, folder]));
    const known = new Map<string, boolean>();

    const meets = (item: RuleItem) => ('tag' in item ? tags.has(item.tag) : contains(item.folder));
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

    return new Set(folders.map(({ id }) => id).filter(contains));
}
