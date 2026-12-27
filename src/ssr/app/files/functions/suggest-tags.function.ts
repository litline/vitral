import { FileMetadata } from '@package';

import { FileKind, kindOf } from '../../../../metadata/functions/kind-of.function';

/** What is known of a file before it is prepared */
export interface ISuggestable {
    name: string;
    type: string;
    path: string;
    metadata: FileMetadata;
}

export interface ISuggestions {
    /** Name of each one by its key, in the order they are shown */
    names: Map<string, string>;
    /** Keys for each file, in the same order as the files */
    of: string[][];
    /** Folders that were left out. Only with more than anybody has */
    ignored: number;
}

/** `Disco 2` before `Disco 10` */
export const byName = new Intl.Collator(undefined, { numeric: true, caseFirst: 'upper' }).compare;

/** Each one is a tag, and a request to create it. A collection of music has hundreds */
const MOST_FOLDERS = 1000;
/** The one of a tag */
const LONGEST = 64;

/** Capital letters do not make another tag */
export const tagKey = (name: string) => name.toLowerCase();

/** A folder, as the name of a tag */
export const toTagName = (folder: string) => folder.replace(/\s+/g, ' ').trim().slice(0, LONGEST).trim();

/** Tags by what each file is, by the folders where it was and by the year in which it was made. Only offered */
export function suggestTags(files: ISuggestable[], kinds: Record<FileKind, string>): ISuggestions {
    const paths = files.map(({ path }) => path.split('/').map(toTagName).filter(Boolean));
    const folders = chooseFolders(paths);
    const names = new Map<string, string>();
    const add = (name: string) => {
        const key = tagKey(name);

        if (!names.has(key)) {
            names.set(key, name);
        }

        return key;
    };
    const kindsOf = files.map((file) => kindOf(file)).map((kind) => (kind ? [add(kinds[kind])] : []));
    folders.chosen.forEach((name) => add(name));
    const foldersOf = paths.map((path) => path.map(tagKey).filter((key) => folders.chosen.has(key)));
    const years = files.flatMap(({ metadata: { takenAt } }) => takenAt?.slice(0, 4) ?? []);
    [...new Set(years)].sort(byName).forEach(add);
    const yearsOf = files.map(({ metadata: { takenAt } }) => (takenAt ? [add(takenAt.slice(0, 4))] : []));

    return {
        names,
        of: files.map((_, index) => [...new Set([...kindsOf[index], ...foldersOf[index], ...yearsOf[index]])]),
        ignored: folders.ignored,
    };
}

/** The ones that are nearer to what was chosen say more */
function chooseFolders(paths: string[][]) {
    const all = new Map<string, string>();
    // Thousands of files are in a few hundred folders
    const different = [...new Map(paths.map((path) => [path.join('/'), path])).values()];
    const depth = different.reduce((most, { length }) => Math.max(most, length), 0);

    for (let level = 0; level < depth; level++) {
        different
            .flatMap((path) => path[level] ?? [])
            .sort(byName)
            .filter((name) => !all.has(tagKey(name)))
            .forEach((name) => all.set(tagKey(name), all.get(tagKey(name)) ?? name));
    }

    return { chosen: new Map([...all].slice(0, MOST_FOLDERS)), ignored: Math.max(0, all.size - MOST_FOLDERS) };
}
