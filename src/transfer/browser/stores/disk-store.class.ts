import { IDownloadStore } from './download-store.interface';

interface IWritable {
    write(chunk: { type: 'write'; position: number; data: Uint8Array<ArrayBuffer> }): Promise<void>;
    close(): Promise<void>;
    abort(): Promise<void>;
}

type Picker = (options: { suggestedName: string }) => Promise<{ createWritable(): Promise<IWritable> }>;

const picker = () => (globalThis as { showSaveFilePicker?: Picker }).showSaveFilePicker;

/** Straight to the file the user chooses. Only in Chrome and Edge for computers */
export class DiskStore implements IDownloadStore {
    private constructor(private readonly file: IWritable) {}

    public static get supported() {
        return !!picker();
    }

    /** It has to be called when the user presses something. Nothing when it changes its mind */
    public static async open(name: string): Promise<DiskStore | undefined> {
        try {
            const handle = await picker()!({ suggestedName: name });

            return new DiskStore(await handle.createWritable());
        } catch (error) {
            if ((error as Error).name === 'AbortError') {
                return undefined;
            }

            throw error;
        }
    }

    public write(_part: number, position: number, data: Uint8Array<ArrayBuffer>) {
        return this.file.write({ type: 'write', position, data });
    }

    public finish() {
        return this.file.close();
    }

    public async discard() {
        // It may be already closed
        await this.file.abort().catch(() => {});
    }
}
