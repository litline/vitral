import { FolderRule, RuleItem } from '../package';

import { RuleFolder } from './rule-folder.type';

export const ruleItems = ({ all, none }: FolderRule): RuleItem[] => [...all.flatMap(({ any }) => any), ...none];

export const ruleTags = (rule: FolderRule) => ruleItems(rule).flatMap((item) => ('tag' in item ? item.tag : []));

/** Folders that a folder needs to know what it has: the ones of its rule, and its parent */
export const namedFolders = ({ parentId, rule }: RuleFolder) => [
    ...ruleItems(rule).flatMap((item) => ('folder' in item ? item.folder : [])),
    ...(parentId ? [parentId] : []),
];

/** The folder, and everything that hangs from it */
export function withSubfolders(id: string, folders: RuleFolder[]): Set<string> {
    const found = new Set([id]);

    // What is added is also visited
    found.forEach((parent) =>
        folders.filter(({ parentId }) => parentId === parent).forEach((folder) => found.add(folder.id)),
    );

    return found;
}

/** Whoever would be left without something it names, if this folder and its subfolders are deleted */
export function usersOfFolder<T extends RuleFolder>(id: string, folders: T[]): T[] {
    const gone = withSubfolders(id, folders);

    return folders.filter((folder) => !gone.has(folder.id) && namedFolders(folder).some((named) => gone.has(named)));
}

/** Folders that can not be the parent of this one, nor be in its rule: they already need it */
export function dependents(id: string, folders: RuleFolder[]): Set<string> {
    const found = new Set([id]);

    found.forEach((needed) =>
        folders.filter((folder) => namedFolders(folder).includes(needed)).forEach((folder) => found.add(folder.id)),
    );

    return found;
}
