export interface IZipPlace {
    /** Folders, from the outside in */
    path: string[];
    name: string;
}

/** Windows takes none of these, and the rest of systems not all of them */
// eslint-disable-next-line no-control-regex
const WRONG = /[\u0000-\u001f\u007f<>:"/\\|?*]/g;
const RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i;

/** Nobody can put a file out of where the ZIP is opened, and every system can write it */
function safe(name: string) {
    const clean = name
        .normalize('NFC')
        .replace(WRONG, '_')
        .replace(/[. ]+$/, '');

    return !clean || RESERVED.test(clean) ? `_${clean}` : clean;
}

/**
 * Where each file goes in a ZIP. The second one with the same name in the same place is `song (2).mp3`. Two that only
 * change in capital letters are the same for Windows and Mac
 */
export function zipPaths(places: IZipPlace[]): string[] {
    const folders = places.map(({ path }) => path.map(safe));
    const used = new Set<string>();
    /** The next number of each name, to not try all of them again */
    const next = new Map<string, number>();

    // A file can not be called as a folder that is next to it
    folders.forEach((path) =>
        path.forEach((_, index) =>
            used.add(
                path
                    .slice(0, index + 1)
                    .join('/')
                    .toLowerCase(),
            ),
        ),
    );

    return places.map(({ name }, index) => {
        const clean = safe(name);
        const dot = clean.lastIndexOf('.');
        const [stem, extension] = dot > 0 ? [clean.slice(0, dot), clean.slice(dot)] : [clean, ''];
        const place = (file: string) => [...folders[index], file].join('/');
        const wanted = place(clean).toLowerCase();
        let path = place(clean);
        let number = next.get(wanted) ?? 2;

        while (used.has(path.toLowerCase())) {
            path = place(`${stem} (${number++})${extension}`);
        }

        next.set(wanted, number);
        used.add(path.toLowerCase());

        return path;
    });
}
