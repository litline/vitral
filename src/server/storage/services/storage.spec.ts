import { ADA, addPeople, getDatabase } from '@mocks/database.mock';
import { getLoggerService } from '@mocks/logger-service.mock';

import { IBlockIo } from '../interfaces';
import { BlobDeletionService } from './blob-deletion.service';
import { CleaningService } from './cleaning.service';

const UPLOAD = 'cccccccc-0000-4000-8000-000000000001';
const DAY = 24 * 60 * 60_000;

describe('Cleaning', () => {
    let database: Awaited<ReturnType<typeof getDatabase>>;
    let deletions: BlobDeletionService;
    let cleaning: CleaningService;
    const blockIo = {
        delete: vi.fn<IBlockIo['delete']>(),
        info: vi.fn<IBlockIo['info']>(),
        list: vi.fn<IBlockIo['list']>(),
    };
    const logger = getLoggerService();

    const pending = () => database.query('select blob_id as id from blob_deletions order by blob_id');
    const upload = async (days: number) => {
        await database.query(
            `insert into uploads (id, owner_id, name, original_name, size, part_size, updated_at)
             values ($1, $2, 'a', 'a', 2, 1, now() - make_interval(days => $3))`,
            [UPLOAD, ADA, days],
        );
        await database.query(`insert into upload_parts values ($1, 0, 'of-upload', 'hash')`, [UPLOAD]);
    };

    beforeAll(async () => {
        database = await getDatabase();
        await addPeople(database);
    });
    afterAll(() => database.close());
    beforeEach(async () => {
        await database.query('truncate files, uploads, upload_parts, blob_deletions cascade');
        blockIo.delete.mockResolvedValue();
        blockIo.list.mockResolvedValue({ data: [] });
        deletions = new BlobDeletionService(database, blockIo, logger);
        cleaning = new CleaningService(database, blockIo, deletions, logger);
    });

    it('should delete what was noted, and try again later what failed', async () => {
        await deletions.add(database, ['a', 'b', 'a']);
        blockIo.delete.mockImplementation(async (id) => {
            if (id === 'b') {
                throw new Error('down');
            }
        });

        await expect(deletions.run()).resolves.toBe(1);
        await expect(pending()).resolves.toStrictEqual([{ id: 'b' }]);

        // Not yet
        await expect(deletions.run()).resolves.toBe(0);
        expect(blockIo.delete).toHaveBeenCalledTimes(2);

        blockIo.delete.mockResolvedValue();
        await database.query('update blob_deletions set next_attempt_at = now()');
        await expect(deletions.run()).resolves.toBe(1);
        await expect(pending()).resolves.toStrictEqual([]);
    });

    it('should delete more than what fits in one go', async () => {
        await deletions.add(
            database,
            Array.from({ length: 150 }, (_, index) => `${index}`),
        );

        await expect(deletions.run()).resolves.toBe(150);
    });

    it('should forget the uploads nobody continues', async () => {
        await upload(8);
        await cleaning.run();

        await expect(database.query('select * from uploads')).resolves.toStrictEqual([]);
        expect(blockIo.delete).toHaveBeenCalledExactlyOnceWith('of-upload');
    });

    it('should delete only old loose parts of ours that belong to nothing', async () => {
        await upload(1);
        await database.query(
            `insert into files (id, owner_id, name, original_name, size, blob_id) values ($1, $2, 'a', 'a', 1, 'of-file')`,
            [UPLOAD, ADA],
        );
        const old = new Date(Date.now() - 2 * DAY);
        const blobs: Record<string, Awaited<ReturnType<IBlockIo['info']>>> = {
            loose: { createdAt: old, metadata: { app: 'vitral', kind: 'part' } },
            recent: { createdAt: new Date(), metadata: { app: 'vitral', kind: 'part' } },
            foreign: { createdAt: old, metadata: {} },
            // After restoring an old copy of the database, this is all that is left of a file
            lost: { createdAt: old, metadata: { app: 'vitral', kind: 'file' } },
        };
        blockIo.info.mockImplementation(async (id) => blobs[id]);
        blockIo.list
            .mockResolvedValueOnce({ data: ['of-upload', 'of-file', 'loose', 'recent'], next: 'recent' })
            .mockResolvedValueOnce({ data: ['foreign', 'lost'] });

        await cleaning.run();

        expect(blockIo.list).toHaveBeenLastCalledWith('recent');
        expect(blockIo.delete).toHaveBeenCalledExactlyOnceWith('loose');
        expect(logger.warn).toHaveBeenCalledWith(expect.any(String), { files: 1 });
    });
});
