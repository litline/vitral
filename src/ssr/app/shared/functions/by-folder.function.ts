import { ShareFile } from '@package';

export interface IFolderFiles {
    path: string[];
    files: ShareFile[];
}

/** The files of a link as they are seen: the loose ones first, and then each folder, everything by name */
export function byFolder(files: ShareFile[], locale: string): IFolderFiles[] {
    const { compare } = new Intl.Collator(locale, { numeric: true, sensitivity: 'base' });
    const folders = new Map<string, IFolderFiles>();

    for (const file of files) {
        const key = JSON.stringify(file.path);
        const folder = folders.get(key) ?? { path: file.path, files: [] };

        folder.files.push(file);
        folders.set(key, folder);
    }

    const order = (a: string[], b: string[]) => {
        const index = a.findIndex((name, position) => position >= b.length || compare(name, b[position]) !== 0);

        // Whoever is inside goes after whoever has it
        if (index < 0) {
            return a.length - b.length;
        }

        return index >= b.length ? 1 : compare(a[index], b[index]);
    };

    return [...folders.values()]
        .map(({ path, files: inside }) => ({ path, files: inside.sort((a, b) => compare(a.name, b.name)) }))
        .sort((a, b) => order(a.path, b.path));
}

/** Only the first ones, without empty folders */
export function firstOf(folders: IFolderFiles[], count: number): IFolderFiles[] {
    let left = count;

    return folders.flatMap(({ path, files }) => {
        const some = files.slice(0, left);

        left -= some.length;

        return some.length ? { path, files: some } : [];
    });
}
