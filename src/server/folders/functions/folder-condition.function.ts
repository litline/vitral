import { RuleItem } from '../../../package';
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

/** Of a file that is in no folder. Subfolders never add anything, so the ones without parent are enough */
export function unclassifiedCondition(folders: Map<string, RuleFolder>, params: unknown[]): string {
    const roots = [...folders.values()].filter(({ parentId }) => !parentId);

    return roots.length ? roots.map(({ id }) => `not ${folderCondition(id, folders, params)}`).join(' and ') : 'true';
}
