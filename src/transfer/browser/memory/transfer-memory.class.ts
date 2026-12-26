import { MemoryRecord } from './memory-record.type';

const STORE = 'records';
/** What nobody continues in this time is forgotten */
const EXPIRES = 7 * 24 * 60 * 60_000;

const answer = <T>(request: IDBRequest<T>) =>
    new Promise<T>((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });

/** What this browser remembers of the transfers that are halfway, for when the page is closed */
export class TransferMemory {
    private database?: Promise<IDBDatabase>;
    /** What this page takes care of: another tab does not touch it */
    private readonly owned = new Map<string, () => void>();

    /** What nobody is taking care of, which is now of this page */
    public async take(user: string): Promise<MemoryRecord[]> {
        const taken: MemoryRecord[] = [];

        for (const record of await this.all()) {
            if (await this.own(record.id)) {
                if (record.at < Date.now() - EXPIRES) {
                    await this.delete(record.id);
                } else if (record.user === user) {
                    taken.push(record);
                } else {
                    this.release(record.id);
                }
            }
        }

        return taken;
    }

    public async all(): Promise<MemoryRecord[]> {
        return this.run('readonly', (store) => store.getAll());
    }

    public async save(record: MemoryRecord) {
        await this.own(record.id);
        await this.run('readwrite', (store) => store.put(record));
    }

    public async delete(id: string) {
        await this.run('readwrite', (store) => store.delete(id));
        this.release(id);
    }

    private async own(id: string) {
        if (this.owned.has(id)) {
            return true;
        }

        return new Promise<boolean>((resolve, reject) => {
            navigator.locks
                .request(`vitral-transfer-${id}`, { ifAvailable: true }, (lock) => {
                    resolve(!!lock);

                    // It is ours until the page is closed
                    return lock ? new Promise<void>((release) => this.owned.set(id, release)) : undefined;
                })
                .catch(reject);
        });
    }

    private release(id: string) {
        this.owned.get(id)?.();
        this.owned.delete(id);
    }

    private async run<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>) {
        // Asked for again when it fails: it may have been a moment
        this.database ??= this.open();
        this.database.catch(() => (this.database = undefined));

        return answer(work((await this.database).transaction(STORE, mode).objectStore(STORE)));
    }

    private open() {
        const request = indexedDB.open('vitral', 1);

        request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: 'id' });

        return answer(request);
    }
}
