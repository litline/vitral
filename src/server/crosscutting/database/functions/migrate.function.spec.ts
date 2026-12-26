import { getDatabase } from '@mocks/database.mock';

import { migrate } from './migrate.function';

describe('migrate', () => {
    let database: Awaited<ReturnType<typeof getDatabase>>;
    let before: string[][];

    beforeAll(async () => {
        database = await getDatabase();
        const applied = await database.query('select version from migrations');
        before = applied.map(() => ['this is not SQL, and it already ran']);
    });
    afterAll(() => database.close());

    it('should leave everything as it was when one fails', async () => {
        await expect(migrate(database, [...before, ['create table half (id int)', 'broken']])).rejects.toThrow();
        await expect(database.query('select * from half')).rejects.toThrow('does not exist');
    });

    it('should run only the ones that are missing', async () => {
        await expect(migrate(database, [...before, ['create table later (id int)']])).resolves.toBe(1);
        await expect(migrate(database, [...before, ['neither is this']])).resolves.toBe(0);
        await expect(database.query('select * from later')).resolves.toStrictEqual([]);
    });
});
