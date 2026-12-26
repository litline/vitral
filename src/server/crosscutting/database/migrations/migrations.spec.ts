import { PGlite } from '@electric-sql/pglite';

import { MIGRATIONS } from '.';

const OWNER = 'aaaaaaaa-0000-4000-8000-000000000001';

/** With what was already there: an empty database would accept almost anything */
describe('002-tags', () => {
    let database: PGlite;

    // Starting it is what takes long
    beforeAll(async () => {
        database = new PGlite();
        await database.waitReady;
    });
    afterAll(() => database.close());

    it('should keep the files and the uploads of before, prepared the first and to prepare the second', async () => {
        const [files, tags] = MIGRATIONS;

        for (const statement of files) {
            await database.query(statement);
        }

        await database.query(`insert into users (id, name) values ($1, 'Ada')`, [OWNER]);
        await database.query(
            `insert into files (id, owner_id, name, size, blob_id) values (gen_random_uuid(), $1, 'old.jpg', 1, 'blob')`,
            [OWNER],
        );
        await database.query(
            `insert into uploads (id, owner_id, name, size, part_size) values (gen_random_uuid(), $1, 'half.mkv', 9, 3)`,
            [OWNER],
        );

        for (const statement of tags) {
            await database.query(statement);
        }

        const read = async (sql: string) => (await database.query(sql)).rows;
        await expect(read('select name, description, tag_ids, ready, trashed_at from files')).resolves.toStrictEqual([
            { name: 'old.jpg', description: '', tag_ids: [], ready: true, trashed_at: null },
        ]);
        await expect(read('select name, original_name, tag_ids, ready from uploads')).resolves.toStrictEqual([
            { name: 'half.mkv', original_name: 'half.mkv', tag_ids: [], ready: false },
        ]);
    });
});
