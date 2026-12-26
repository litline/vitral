import { IDownloadStore } from './download-store.interface';
import { giveFile } from './give-file.function';
import { PrivateStoreAnswer, PrivateStoreRequest } from './private-store.messages';

const FOLDER = 'downloads';
/** Of a page that was closed. Giving a file to the user goes on for a while after closing it */
const OLD = 60 * 60_000;
/** Firefox asks the user, who may not answer */
const ANSWER = 30_000;

const folder = async () => (await navigator.storage.getDirectory()).getDirectoryHandle(FOLDER, { create: true });
/** More space than what a page has by default. Chrome decides alone */
const askForSpace = () =>
    Promise.race([
        navigator.storage.persist().catch(() => false),
        new Promise<false>((resolve) => setTimeout(() => resolve(false), ANSWER)),
    ]);
const lockName = (id: string) => `vitral-download-${id}`;

/**
 * Private storage of the browser (OPFS). The parts are written as they arrive, in any order and without filling the
 * memory, and at the end the browser copies the file to the downloads of the user
 */
export class PrivateStore implements IDownloadStore {
    public readonly copy = true;

    private lastId = 0;
    private readonly waiting = new Map<number, { resolve(): void; reject(error: Error): void }>();

    private constructor(
        public readonly id: string,
        private readonly name: string,
        private readonly worker: Worker,
        private readonly unlock: () => void,
    ) {
        worker.onmessage = ({ data: { id: request, error } }: MessageEvent<PrivateStoreAnswer>) => {
            const { resolve, reject } = this.waiting.get(request)!;

            this.waiting.delete(request);

            if (error) {
                reject(Object.assign(new Error(error.message), { name: error.name }));
            } else {
                resolve();
            }
        };
        worker.onerror = ({ message }) => {
            this.waiting.forEach(({ reject }) => reject(new Error(message)));
            this.waiting.clear();
        };
    }

    /** Fails when the browser does not have that much space for us */
    public static async open(name: string, size: number, worker: Worker, known?: string): Promise<PrivateStore> {
        const id = known ?? crypto.randomUUID();
        const unlock = await new Promise<() => void>((locked, failed) => {
            navigator.locks
                .request(lockName(id), { ifAvailable: true }, (lock) => {
                    return lock ? new Promise<void>((release) => locked(release)) : failed(new Error('In use'));
                })
                .catch(failed);
        });
        const store = new PrivateStore(id, name, worker, unlock);
        const reserve = () => store.ask({ action: 'open', folder: FOLDER, name: id, size, again: !!known });

        try {
            await reserve().catch(async (error: Error) => {
                // Firefox only gives 10 GB without asking
                if (error.name !== 'QuotaExceededError' || !(await askForSpace())) {
                    throw error;
                }

                await reserve();
            });

            return store;
        } catch (error) {
            await store.discard();
            throw error;
        }
    }

    /** One of another visit, that has not been opened */
    public static async remove(id: string) {
        await (await folder()).removeEntry(id);
    }

    /** Deletes what other visits left, except the ones that can go on */
    public static async clean(keep: string[] = []) {
        const downloads = await folder();

        for await (const [id, handle] of downloads.entries()) {
            if (keep.includes(id)) {
                continue;
            }

            await navigator.locks.request(lockName(id), { ifAvailable: true }, async (lock) => {
                if (lock && (await (handle as FileSystemFileHandle).getFile()).lastModified < Date.now() - OLD) {
                    await downloads.removeEntry(id);
                }
            });
        }
    }

    public write(_part: number, offset: number, data: Uint8Array<ArrayBuffer>) {
        return this.ask({ action: 'write', offset, data }, [data.buffer]);
    }

    public async finish() {
        await this.ask({ action: 'close' });
        giveFile(await (await (await folder()).getFileHandle(this.id)).getFile(), this.name);
    }

    public async discard() {
        await this.ask({ action: 'close' }).catch(() => {});
        this.worker.terminate();
        await folder()
            .then((downloads) => downloads.removeEntry(this.id))
            .catch(() => {});
        this.unlock();
    }

    private ask(request: PrivateStoreRequest, transfer: Transferable[] = []) {
        return new Promise<void>((resolve, reject) => {
            const id = ++this.lastId;

            this.waiting.set(id, { resolve, reject });
            this.worker.postMessage({ ...request, id }, transfer);
        });
    }
}
