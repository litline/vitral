import { IPlannedFolder } from './plan-folders.function';

export interface ITreeRow {
    /** The same tag can be in several places: this one is only here */
    id: number;
    name: string;
    /** Key of its tag */
    tag: string;
    depth: number;
}

/** The planned folders as they are read: each one followed by what it has inside */
export function folderTree(folders: IPlannedFolder[]): ITreeRow[] {
    const inside = new Map<number | undefined, number[]>();

    folders.forEach(({ parent }, index) => inside.set(parent, [...(inside.get(parent) ?? []), index]));

    const rows = (parent: number | undefined, depth: number): ITreeRow[] =>
        (inside.get(parent) ?? []).flatMap((id) => [
            { id, name: folders[id].name, tag: folders[id].tag, depth },
            ...rows(id, depth + 1),
        ]);

    return rows(undefined, 0);
}
