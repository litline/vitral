import { RuleItem } from '../../../package';
import { ruleTags } from '../../../rules/named-folders.function';
import { RuleFolder } from '../../../rules/rule-folder.type';

/**
 * Condition in SQL over the `tag_ids` of a file to be in a folder. What changes goes to `params`, which are the ones of
 * the whole query. There can not be cycles: they are refused when a folder is saved
 */
export function folderCondition(id: string, folders: Map<string, RuleFolder>, params: unknown[]): string {
    const { parentId, rule } = folders.get(id)!;

    const some = (items: RuleItem[]) => {
        const tags = items.flatMap((item) => ('tag' in item ? item.tag : []));
        const named = items.flatMap((item) => ('folder' in item ? item.folder : []));

        return `(${[
            ...(tags.length ? [`tag_ids && $${params.push(tags)}::int[]`] : []),
            ...named.map((folder) => folderCondition(folder, folders, params)),
        ].join(' or ')})`;
    };

    return `(${[
        ...(parentId ? [folderCondition(parentId, folders, params)] : []),
        ...rule.all.map(({ any }) => some(any)),
        ...(rule.none.length ? [`not ${some(rule.none)}`] : []),
    ].join(' and ')})`;
}

/** The tags that are enough to be in a folder, each one by itself. Nothing, when it asks for something else */
const enoughTags = ({ rule: { all, none } }: RuleFolder) =>
    all.length === 1 && !none.length && all[0].any.every((item) => 'tag' in item) ? ruleTags({ all, none }) : undefined;

/** Of a file that is in no folder. Subfolders never add anything, so the ones without parent are enough */
export function unclassifiedCondition(folders: Map<string, RuleFolder>, params: unknown[]): string {
    const roots = [...folders.values()].filter(({ parentId }) => !parentId);
    const tags = roots.flatMap((folder) => enoughTags(folder) ?? []);
    const others = roots.filter((folder) => !enoughTags(folder));

    return `(${[
        // Most folders are only a tag, and most files here have none. Folder by folder, every file is compared with all
        ...(tags.length ? [`(tag_ids = '{}' or not tag_ids && $${params.push([...new Set(tags)])}::int[])`] : []),
        ...others.map(({ id }) => `not ${folderCondition(id, folders, params)}`),
    ].join(' and ') || 'true'})`;
}
