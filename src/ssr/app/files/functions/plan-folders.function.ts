import { byName, tagKey, toTagName } from './suggest-tags.function';

export interface IPlannedFolder {
    name: string;
    /** Key of the tag that its rule asks for */
    tag: string;
    /** Position in the list of the one that has it. Always before */
    parent?: number;
}

/** Each one is a request. The same as the tags: a folder without its files would be worse than none */
const MOST = 1000;

/**
 * The same folders that the files had in the device, but made of rules. The ones whose tag is not wanted are skipped, and
 * what was inside of them goes to the one above
 */
export function planFolders(paths: string[], wanted: (key: string) => boolean): IPlannedFolder[] {
    const folders: IPlannedFolder[] = [];
    const positions = new Map<string, number>();
    const chains = [...new Set(paths)].sort(byName).map((path) => path.split('/').map(toTagName).filter(Boolean));
    const depth = chains.reduce((most, { length }) => Math.max(most, length), 0);

    // By levels: if some are left out, they are the deepest ones
    for (let level = 1; level <= depth; level++) {
        for (const chain of chains.filter(({ length }) => length >= level)) {
            // `Fotos/Fotos` would be twice the same
            const names = unique(chain.slice(0, level).filter((name) => wanted(tagKey(name))));
            const above = names.slice(0, -1).map(tagKey).join('/');
            const place = names.map(tagKey).join('/');

            if (names.length && !positions.has(place) && folders.length < MOST) {
                const name = names.at(-1)!;

                positions.set(place, folders.length);
                folders.push({ name, tag: tagKey(name), parent: positions.get(above) });
            }
        }
    }

    return folders;
}

const unique = (names: string[]) =>
    names.filter((name, index) => names.findIndex((one) => tagKey(one) === tagKey(name)) === index);
