import { IDatabase } from '../interfaces';
import { MIGRATIONS } from '../migrations';

/** Any number, the same in every server: two of them starting at once would do it twice */
const LOCK = 8_471_325;

/** Runs the ones that are missing, in order. Each one is never changed after it is released: another one is added */
export async function migrate(database: IDatabase, migrations = MIGRATIONS): Promise<number> {
    return database.transaction(async (transaction) => {
        await transaction.query('select pg_advisory_xact_lock($1)', [LOCK]);
        await transaction.query(
            'create table if not exists migrations (version int primary key, applied_at timestamptz not null default now())',
        );

        const [{ version }] = await transaction.query<{ version: number }>(
            'select coalesce(max(version), 0)::int as version from migrations',
        );
        const missing = migrations.slice(version);

        for (const [index, statements] of missing.entries()) {
            for (const statement of statements) {
                await transaction.query(statement);
            }

            await transaction.query('insert into migrations (version) values ($1)', [version + index + 1]);
        }

        return missing.length;
    });
}
