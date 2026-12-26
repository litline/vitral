import { IDBFactory } from 'fake-indexeddb';

import { IUploadRecord } from './memory-record.type';
import { TransferMemory } from './transfer-memory.class';

const DAY = 24 * 60 * 60_000;

describe('TransferMemory', () => {
    /** Names of what each page takes care of */
    const held = new Set<string>();

    const getRecord = (id: string, more: Partial<IUploadRecord> = {}): IUploadRecord => ({
        id,
        kind: 'upload',
        user: 'ada',
        at: Date.now(),
        handles: [],
        entries: [{ path: 'Fotos', name: 'a.jpg', size: 1, modifiedAt: 5, plan: { tagIds: [1] } }],
        ...more,
    });
    const ids = (records: { id: string }[]) => records.map(({ id }) => id).sort();

    beforeEach(() => {
        held.clear();
        vi.stubGlobal('navigator', {
            locks: {
                request: async (name: string, _: object, work: (lock: object | null) => Promise<void> | undefined) => {
                    if (held.has(name)) {
                        return work(null);
                    }

                    held.add(name);
                    await work({});
                    held.delete(name);

                    return undefined;
                },
            },
        });
        vi.stubGlobal('indexedDB', new IDBFactory());
    });
    afterEach(() => vi.unstubAllGlobals());

    it('should give back what was left when the page that had it is closed', async () => {
        const page = new TransferMemory();
        await page.save(getRecord('a'));
        await page.save(getRecord('b'));
        const tab = new TransferMemory();
        await expect(tab.take('ada')).resolves.toStrictEqual([]);

        // It is closed
        held.clear();
        const next = new TransferMemory();
        const taken = await next.take('ada');
        expect(ids(taken)).toStrictEqual(['a', 'b']);
        expect(taken[0]).toMatchObject({ entries: [{ plan: { tagIds: [1] } }] });
        await expect(tab.take('ada')).resolves.toStrictEqual([]);

        await next.delete('a');
        await expect(next.all().then(ids)).resolves.toStrictEqual(['b']);
    });

    it('should not show what is of someone else, and forget what nobody continues', async () => {
        const page = new TransferMemory();
        await page.save(getRecord('mine', { at: Date.now() - 6 * DAY }));
        await page.save(getRecord('bob', { user: 'bob' }));
        await page.save(getRecord('old', { user: 'bob', at: Date.now() - 8 * DAY }));
        held.clear();

        await expect(new TransferMemory().take('ada').then(ids)).resolves.toStrictEqual(['mine']);
        await expect(page.all().then(ids)).resolves.toStrictEqual(['bob', 'mine']);
        // Bob enters in another tab
        await expect(new TransferMemory().take('bob').then(ids)).resolves.toStrictEqual(['bob']);
    });

    it('should try again to open where it is saved', async () => {
        const open = vi.spyOn(indexedDB, 'open').mockImplementationOnce(() => {
            throw new Error('Private window');
        });
        const memory = new TransferMemory();
        await expect(memory.all()).rejects.toThrow('Private window');
        await expect(memory.all()).resolves.toStrictEqual([]);
        open.mockRestore();
    });
});
