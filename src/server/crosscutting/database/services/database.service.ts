import { inject, injectable } from 'inversify';
import pg from 'pg';

import { CommonTokens, IEnvironmentService, ILoggerService } from '../../common';

import { migrate } from '../functions/migrate.function';
import { IDatabase, IDatabaseService } from '../interfaces';

const { Pool, types } = pg;

// Sizes are bigint, which arrive as text. Every number up to 9 PB is exact in JavaScript
types.setTypeParser(types.builtins.INT8, Number);

type Queryable = Pick<pg.Pool, 'query'>;

/** PostgreSQL */
@injectable()
export class DatabaseService implements IDatabaseService {
    private readonly pool;

    constructor(
        @inject(CommonTokens.IEnvironmentService) environment: Pick<IEnvironmentService, 'databaseUrl'>,
        @inject(CommonTokens.ILoggerService) private readonly loggerService: ILoggerService,
    ) {
        // It does not connect until the first query
        this.pool = new Pool({ connectionString: environment.databaseUrl, max: 10, connectionTimeoutMillis: 10_000 });
        // A connection that was idle: the next query opens another one
        this.pool.on('error', (error) => loggerService.warn('Connection with the database lost', { error }));
    }

    public query<T extends object>(sql: string, params?: unknown[]) {
        return this.run<T>(this.pool, sql, params);
    }

    public async transaction<T>(work: (database: IDatabase) => Promise<T>): Promise<T> {
        const client = await this.pool.connect();
        const database: IDatabase = {
            query: (sql, params) => this.run(client, sql, params),
            // Already inside of one
            transaction: (inner) => inner(database),
        };
        let broken: Error | undefined;

        try {
            await client.query('begin');
            const result = await work(database);
            await client.query('commit');

            return result;
        } catch (error) {
            await client.query('rollback').catch((reason: Error) => (broken = reason));
            throw error;
        } finally {
            client.release(broken);
        }
    }

    public async migrate() {
        const applied = await migrate(this);

        if (applied) {
            this.loggerService.info('Database updated', { migrations: applied });
        }
    }

    public close() {
        return this.pool.end();
    }

    private async run<T extends object>(queryable: Queryable, sql: string, params?: unknown[]) {
        return (await queryable.query(sql, params)).rows as T[];
    }
}
