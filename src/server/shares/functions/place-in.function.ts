import { Folder } from '../../../package';
import { folderFinder } from '../../../rules/folder-finder.function';
import { withSubfolders } from '../../../rules/named-folders.function';

type Named = Pick<Folder, 'id' | 'name' | 'parentId' | 'rule'>;

/**
 * Where to see a file inside of a folder, by its tags: names of its subfolders. A file can be in several of them, and a
 * link has it only once: in the deepest one, and between equals in the first one by name
 */
export function placeIn(rootId: string, folders: Named[]): (tagIds: number[]) => string[] {
    const inside = withSubfolders(rootId, folders);
    const foldersOf = folderFinder(folders);
    const byId = new Map(folders.map((folder) => [folder.id, folder]));
    const pathOf = (id: string): string[] => {
        const { name, parentId } = byId.get(id)!;

        return id === rootId ? [] : [...pathOf(parentId!), name];
    };
    const paths = new Map([...inside].map((id) => [id, pathOf(id)]));
    // Thousands of files have the same tags
    const known = new Map<string, string[]>();

    return (tagIds) => {
        const key = tagIds.join();
        const before = known.get(key);

        if (before) {
            return before;
        }

        const [path = []] = [...foldersOf(tagIds)]
            .flatMap((id) => (inside.has(id) ? [paths.get(id)!] : []))
            .sort((a, b) => b.length - a.length || (a.join('\n') < b.join('\n') ? -1 : 1));

        known.set(key, path);

        return path;
    };
}
