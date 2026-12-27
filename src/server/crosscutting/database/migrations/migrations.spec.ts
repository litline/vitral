import { PGlite } from '@electric-sql/pglite';

import { MIGRATIONS } from '.';

const OWNER = 'aaaaaaaa-0000-4000-8000-000000000001';
/** With the color that they had by their name */
const AUTOMATIC = [
    ['Musica', 'blue'],
    ['20 Golpes', 'red'],
    ['Boikot', 'red'],
    ['Año ñandú', 'green'],
    ['日本 🎵', 'red'],
    ['a', 'yellow'],
];

/** With what was already there: an empty database would accept almost anything */
describe('Migrations', () => {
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

    // After the one above, with the same data
    it('should fill what the files of before need to be found and not repeated', async () => {
        for (const statement of MIGRATIONS[2]) {
            await database.query(statement);
        }

        await database.query(`update files set description = 'Mérida'`);
        const { rows } = await database.query(
            'select original_name, path, metadata, location, trim(search_text) as text from files',
        );

        expect(rows).toStrictEqual([
            { original_name: 'old.jpg', path: '', metadata: {}, location: null, text: 'old.jpg merida' },
        ]);
    });

    it('should give each tag the closest color of the ones there are now', async () => {
        const before = ['sky', 'water', 'sage', 'lime', 'honey', 'peach', 'coral', 'rose', 'mauve', 'mist'];

        for (const hue of before) {
            await database.query('insert into tags (owner_id, name, hue) values ($1, $2, $2)', [OWNER, hue]);
        }

        for (const statement of MIGRATIONS[3]) {
            await database.query(statement);
        }

        const { rows } = await database.query<{ hue: string }>('select hue from tags order by id');
        expect(rows.map(({ hue }) => hue)).toStrictEqual(
            ['blue', 'blue', 'green', 'green', 'yellow', 'orange', 'red', 'pink', 'pink', 'gray'],
        );
    });

    it('should give back the space of the installers, which are in GitHub now', async () => {
        for (const statement of MIGRATIONS[4]) {
            await database.query(statement);
        }

        await database.query(
            `insert into installers (format, name, version, size, sha256, blob_id) values ('deb', 'a', '1', 1, 'a', 'blob')`,
        );

        for (const statement of MIGRATIONS[5]) {
            await database.query(statement);
        }

        const { rows } = await database.query('select blob_id from blob_deletions');
        expect(rows).toStrictEqual([{ blob_id: 'blob' }]);
        await expect(database.query('select from installers')).rejects.toThrow();
    });

    it('should forget the colors that nobody chose, and keep the others', async () => {
        await database.query('delete from tags');

        for (const [name, hue] of [...AUTOMATIC, ['Capaz', 'gray']]) {
            await database.query('insert into tags (owner_id, name, hue) values ($1, $2, $3)', [OWNER, name, hue]);
        }

        for (const statement of MIGRATIONS[6]) {
            await database.query(statement);
        }

        const { rows } = await database.query<{ hue: string | null }>('select hue from tags order by id');
        expect(rows.map(({ hue }) => hue)).toStrictEqual([...AUTOMATIC.map(() => null), 'gray']);
    });

    it('should keep whoever could not share without links', async () => {
        for (const statement of [...MIGRATIONS[7], ...MIGRATIONS[8]]) {
            await database.query(statement);
        }

        await database.query(
            `insert into users (id, name, can_share) values ('bbbbbbbb-0000-4000-8000-000000000002', 'Bob', false)`,
        );

        for (const statement of MIGRATIONS[9]) {
            await database.query(statement);
        }

        const { rows } = await database.query('select name, quota, max_file, max_links from users order by name');
        expect(rows).toStrictEqual([
            { name: 'Ada', quota: null, max_file: null, max_links: null },
            { name: 'Bob', quota: null, max_file: null, max_links: 0 },
        ]);
    });
});
