import { PGlite, Transaction } from '@electric-sql/pglite';

import { migrate } from '../src/server/crosscutting/database/functions/migrate.function';
import { IDatabase } from '../src/server/crosscutting/database/interfaces';

const wrap = (lite: Pick<Transaction, 'query'>): IDatabase => {
    const database: IDatabase = {
        query: async (sql, params) => (await lite.query(sql, params)).rows as never,
        transaction: (work) => work(database),
    };

    return database;
};

/** PostgreSQL inside of the test, with every table and nothing in them. One connection: nothing runs at once */
export async function getDatabase(): Promise<IDatabase & { close(): Promise<void> }> {
    const lite = new PGlite();
    const database = {
        ...wrap(lite),
        transaction: <T>(work: (database: IDatabase) => Promise<T>) =>
            lite.transaction((transaction) => work(wrap(transaction))) as Promise<T>,
        close: () => lite.close(),
    };

    await migrate(database);

    return database;
}

export const ADA = 'aaaaaaaa-0000-4000-8000-000000000001';
export const BOB = 'bbbbbbbb-0000-4000-8000-000000000002';

/** Two people that have entered some time */
export async function addPeople(database: IDatabase) {
    await database.query('insert into users (id, name, email) values ($1, $2, $3), ($4, $5, null)', [
        ADA,
        'Ada',
        'ada@example.com',
        BOB,
        'Bob',
    ]);
}
