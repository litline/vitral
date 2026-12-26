import { factsOf } from './file-key.function';
import { canRemember, droppedHandles, folderOf, openAgain, pick, withoutRubbish } from './pick.function';

const DATE = { lastModified: 5 };

/** A folder of the device, as Chrome gives it */
function getFolder(name: string, children: object[], permission = 'granted') {
    const find = (kind: string, wanted: string) =>
        children.find((child) => (child as FileSystemHandle).kind === kind && (child as FileSystemHandle).name === wanted);
    const get = (kind: string) => async (wanted: string) => {
        const child = find(kind, wanted);

        if (!child) {
            throw new DOMException('Not there', 'NotFoundError');
        }

        return child;
    };

    return {
        kind: 'directory',
        name,
        values: async function* () {
            yield* children;
        },
        getDirectoryHandle: get('directory'),
        getFileHandle: get('file'),
        requestPermission: async () => permission,
    } as unknown as FileSystemDirectoryHandle;
}

const getFile = (name: string, content = 'a', read?: () => Promise<File>) =>
    ({
        kind: 'file',
        name,
        getFile: read ?? (async () => new File([content], name, DATE)),
    }) as unknown as FileSystemFileHandle;

describe('Picker', () => {
    const broken = getFile('broken.jpg', '', () => Promise.reject(new DOMException('', 'NotReadableError')));
    const photos = getFolder('Fotos', [getFile('a.jpg'), broken, getFolder('Roma', [getFile('b.jpg')])]);
    const names = (files: { file: File; path: string }[]) => files.map(({ file, path }) => `${path}|${file.name}`);

    afterEach(() => vi.unstubAllGlobals());

    it('should give every file of a folder with its path', async () => {
        vi.stubGlobal('showDirectoryPicker', async () => photos);
        const picked = await pick(true);

        expect(names(picked!.files)).toStrictEqual(['Fotos|a.jpg', 'Fotos/Roma|b.jpg']);
        expect(picked!.handles).toStrictEqual([photos]);
    });

    it('should give the files that are chosen alone, or nothing when the user changes its mind', async () => {
        vi.stubGlobal('showOpenFilePicker', async () => [getFile('a.jpg')]);
        expect(names((await pick(false))!.files)).toStrictEqual(['|a.jpg']);

        vi.stubGlobal('showOpenFilePicker', () => Promise.reject(new DOMException('', 'AbortError')));
        await expect(pick(false)).resolves.toBeUndefined();
        vi.stubGlobal('showOpenFilePicker', () => Promise.reject(new DOMException('', 'SecurityError')));
        await expect(pick(false)).rejects.toMatchObject({ name: 'SecurityError' });
    });

    it('should only use the window that remembers where it is good', () => {
        vi.stubGlobal('navigator', { userAgent: 'Linux' });
        expect([canRemember(true), canRemember(false)]).toStrictEqual([false, false]);
        vi.stubGlobal('showDirectoryPicker', () => {});
        vi.stubGlobal('showOpenFilePicker', () => {});
        expect([canRemember(true), canRemember(false)]).toStrictEqual([true, true]);
        vi.stubGlobal('navigator', { userAgent: 'Android 16' });
        expect([canRemember(true), canRemember(false)]).toStrictEqual([true, false]);
    });

    it('should remember what is dropped only when it can be with all of it', async () => {
        const item = (handle?: object | null) => ({
            kind: 'file',
            ...(handle !== undefined && { getAsFileSystemHandle: async () => handle }),
        });
        const drop = (...items: object[]) => droppedHandles({ items } as unknown as DataTransfer);

        await expect(drop(item(photos), { kind: 'string' })).resolves.toStrictEqual([photos]);
        await expect(drop(item(photos), item(null))).resolves.toStrictEqual([]);
        // Firefox
        await expect(drop(item())).resolves.toStrictEqual([]);
    });

    it('should read again only what was left and has not changed', async () => {
        const wanted = [
            { path: 'Fotos/Roma', name: 'b.jpg' },
            { path: 'Fotos', name: 'a.jpg', size: 9 },
            { path: 'Fotos/Gone', name: 'c.jpg' },
            { path: '', name: 'alone.jpg' },
        ].map((facts) => ({ size: 1, modifiedAt: 5, ...facts }));
        const found = await openAgain([photos, getFile('alone.jpg')], wanted);

        expect(names(found)).toStrictEqual(['Fotos/Roma|b.jpg', '|alone.jpg']);
        expect(factsOf(found[0])).toStrictEqual(wanted[0]);
        await expect(openAgain([getFolder('Fotos', [], 'denied')], wanted)).rejects.toMatchObject({
            name: 'NotAllowedError',
        });
    });

    it('should leave out what the system writes in the folders', () => {
        const files = ['Thumbs.db', 'a.jpg', '.DS_Store'].map((name) => ({ file: new File([], name), path: 'Fotos' }));

        expect(names(withoutRubbish(files))).toStrictEqual(['Fotos|a.jpg']);
        // Chosen alone: the user wants it
        expect(withoutRubbish([{ ...files[0], path: '' }])).toHaveLength(1);
        expect(['a.jpg', 'Fotos/Roma/a.jpg'].map(folderOf)).toStrictEqual(['', 'Fotos/Roma']);
    });
});
