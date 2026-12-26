import { inject, injectable } from 'inversify';

import { StorageUpdate } from '../../../package';

import { CommonTokens, IEnvironmentService } from '../../crosscutting/common';
import { conflict } from '../../crosscutting/common/errors/http-error';
import { DatabaseTokens, IDatabase } from '../../crosscutting/database';

import { ILimits, IQuotaService } from '../interfaces';

/** Any number, the same in every server */
const LOCK = 8_471_326;

/**
 * Space of each person and of everybody. What is used is added up from the files and the uploads every time. There is
 * no counter, so it can not be wrong
 */
@injectable()
export class QuotaService implements IQuotaService {
    constructor(
        @inject(DatabaseTokens.IDatabase) private readonly database: IDatabase,
        @inject(CommonTokens.IEnvironmentService)
        private readonly environment: Pick<IEnvironmentService, 'defaultQuota' | 'storageLimit'>,
    ) {}

    public of(userId: string) {
        return this.person(this.database, userId);
    }

    public async reserve(transaction: IDatabase, userId: string, size: number) {
        await transaction.query('select pg_advisory_xact_lock($1)', [LOCK]);

        const { limit, used } = await this.person(transaction, userId);

        if (used + size > limit) {
            throw conflict('QUOTA_EXCEEDED', 'There is no space left for this person');
        }

        const everybody = await this.limitsOf(transaction);

        if ((await this.usedOf(transaction)) + size > everybody.limit) {
            throw conflict('STORAGE_FULL', 'There is no space left for anybody');
        }
    }

    public limits() {
        return this.limitsOf(this.database);
    }

    public async setLimits(limits: StorageUpdate) {
        await this.database.transaction(async (transaction) => {
            for (const [key, value] of Object.entries(limits)) {
                await transaction.query(
                    'insert into settings (key, value) values ($1, $2) on conflict (key) do update set value = excluded.value',
                    [key, value],
                );
            }
        });
    }

    public used() {
        return this.usedOf(this.database);
    }

    private async person(database: IDatabase, userId: string) {
        const { defaultQuota } = await this.limitsOf(database);
        const [{ quota } = { quota: null }] = await database.query<{ quota: number | null }>(
            'select quota from users where id = $1',
            [userId],
        );
        const [{ used }] = await database.query<{ used: number }>(
            `select ((select coalesce(sum(size), 0) from files where owner_id = $1)
                + (select coalesce(sum(size), 0) from uploads where owner_id = $1))::bigint as used`,
            [userId],
        );

        return { limit: quota ?? defaultQuota, used };
    }

    private async limitsOf(database: IDatabase): Promise<ILimits> {
        const rows = await database.query<{ key: string; value: number }>('select key, value from settings');
        const settings = new Map(rows.map(({ key, value }) => [key, value]));

        return {
            limit: settings.get('limit') ?? this.environment.storageLimit,
            defaultQuota: settings.get('defaultQuota') ?? this.environment.defaultQuota,
        };
    }

    private async usedOf(database: IDatabase) {
        const [{ used }] = await database.query<{ used: number }>(
            `select ((select coalesce(sum(size), 0) from files)
                + (select coalesce(sum(size), 0) from uploads))::bigint as used`,
        );

        return used;
    }
}
