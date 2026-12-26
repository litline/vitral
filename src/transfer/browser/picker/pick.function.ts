import { factsOf, fileKey, IFileFacts } from './file-key.function';
import { IPicked, IPickedFile } from './picked-file.interface';

/** Chrome and Edge. The types of the browser do not know it yet */
interface IPickerWindow {
    showOpenFilePicker?(options: { multiple: boolean }): Promise<FileSystemFileHandle[]>;
    showDirectoryPicker?(): Promise<FileSystemDirectoryHandle>;
}

type Askable = FileSystemHandle & { requestPermission?(options: { mode: 'read' }): Promise<PermissionState> };

/** The system leaves them in the folders, and nobody wants them in another place */
const RUBBISH = /^(thumbs\.db|desktop\.ini|\.ds_store|\.directory)$/i;
const AT_ONCE = 50;

const page = () => globalThis as unknown as IPickerWindow;
const isPhone = () => /Android/.test(navigator.userAgent);
const join = (path: string, name: string) => (path ? `${path}/${name}` : name);

/** Whether what is chosen can be read again in another visit. The picker of photos of a phone is better than this one */
export const canRemember = (folder: boolean) =>
    folder ? !!page().showDirectoryPicker : !!page().showOpenFilePicker && !isPhone();

/** Of `Fotos/Roma/a.jpg`, only the folders */
export const folderOf = (path: string) => path.split('/').slice(0, -1).join('/');

export const withoutRubbish = (files: IPickedFile[]) =>
    files.filter(({ file, path }) => !path || !RUBBISH.test(file.name));

/** Nothing when the user changes its mind. It has to be called when the user presses something */
export async function pick(folder: boolean): Promise<IPicked | undefined> {
    try {
        const handles = folder
            ? [await page().showDirectoryPicker!()]
            : await page().showOpenFilePicker!({ multiple: true });

        return { files: (await Promise.all(handles.map((handle) => filesOf(handle)))).flat(), handles };
    } catch (error) {
        if ((error as Error).name === 'AbortError') {
            return undefined;
        }

        throw error;
    }
}

/** What is dropped. Only inside of the event: later there is nothing */
export async function droppedHandles(data: DataTransfer): Promise<FileSystemHandle[]> {
    const items = [...data.items].filter(({ kind }) => kind === 'file');
    const handles = items.map((item) =>
        (
            item as DataTransferItem & { getAsFileSystemHandle?(): Promise<FileSystemHandle | null> }
        ).getAsFileSystemHandle?.(),
    );
    const found = await Promise.all(handles.map((handle) => handle?.catch(() => null)));

    // Without one of them, the user would have to choose it anyway
    return found.every((handle) => !!handle) ? (found as FileSystemHandle[]) : [];
}

/**
 * The files that were left, from what the browser remembers. It has to be called when the user presses something, and
 * fails when the user does not let read any
 */
export async function openAgain(handles: FileSystemHandle[], wanted: IFileFacts[]): Promise<IPickedFile[]> {
    const allowed: FileSystemHandle[] = [];

    for (const handle of handles) {
        const { requestPermission } = handle as Askable;

        if (!requestPermission || (await requestPermission.call(handle, { mode: 'read' })) === 'granted') {
            allowed.push(handle);
        }
    }

    if (!allowed.length) {
        throw new DOMException('The user said no', 'NotAllowedError');
    }

    return inGroups(wanted, async (facts) => {
        for (const handle of allowed) {
            const file = await find(handle, facts).catch(() => undefined);

            if (file && fileKey(factsOf({ file, path: facts.path })) === fileKey(facts)) {
                return [{ file, path: facts.path }];
            }
        }

        return [];
    });
}

async function find(handle: FileSystemHandle, { path, name }: IFileFacts): Promise<File | undefined> {
    if (handle.kind === 'file') {
        return !path && handle.name === name ? (handle as FileSystemFileHandle).getFile() : undefined;
    }

    const [root, ...folders] = path.split('/');

    if (root !== handle.name) {
        return undefined;
    }

    let folder = handle as FileSystemDirectoryHandle;

    for (const child of folders) {
        folder = await folder.getDirectoryHandle(child);
    }

    return (await folder.getFileHandle(name)).getFile();
}

async function filesOf(handle: FileSystemHandle, path = ''): Promise<IPickedFile[]> {
    if (handle.kind === 'file') {
        // One that can not be read does not stop the rest
        return (handle as FileSystemFileHandle).getFile().then(
            (file) => [{ file, path }],
            () => [],
        );
    }

    const children: FileSystemHandle[] = [];

    for await (const child of (handle as FileSystemDirectoryHandle).values()) {
        children.push(child);
    }

    return inGroups(children, (child) => filesOf(child, join(path, handle.name)));
}

async function inGroups<T, R>(items: T[], work: (item: T) => Promise<R[]>): Promise<R[]> {
    const results: R[] = [];

    for (let index = 0; index < items.length; index += AT_ONCE) {
        // Not with `push(...)`: a folder can have more files than what fits in a call
        for (const found of await Promise.all(items.slice(index, index + AT_ONCE).map(work))) {
            found.forEach((one) => results.push(one));
        }
    }

    return results;
}
