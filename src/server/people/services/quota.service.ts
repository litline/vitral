import { inject, injectable } from 'inversify';

import { Limits, StorageUpdate } from '../../../package';

import { AccessTokens, IAccessService } from '../../access';
import { CommonTokens, IEnvironmentService } from '../../crosscutting/common';
import { conflict } from '../../crosscutting/common/errors/http-error';
import { DatabaseTokens, IDatabase } from '../../crosscutting/database';

import { joinLimits } from '../functions/join-limits.function';
import { ILimits, IPersonLimits, IQuotaService } from '../interfaces';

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
        @inject(AccessTokens.IAccessService) private readonly accessService: Pick<IAccessService, 'profiles'>,
        @inject(CommonTokens.IEnvironmentService)
        private readonly environment: Pick<IEnvironmentService, 'defaultQuota' | 'storageLimit'>,
    ) {}

    public async of(userId: string) {
        const [{ quota, maxFile, maxLinks }, used] = await Promise.all([
            this.limitsOf(userId),
            this.usedBy(this.database, userId),
        ]);

        return { limit: quota, used, maxFile, maxLinks };
    }

    public async room(userId: string) {
        const [{ limit, used, maxFile }, everybody, taken] = await Promise.all([
            this.of(userId),
            this.limits(),
            this.used(),
        ]);

        return { limit, used, free: Math.max(0, Math.min(limit - used, everybody.limit - taken)), maxFile };
    }

    public profiles(userId: string) {
        return this.accessService.profiles(userId);
    }

    public async limitsOf(userId: string, database = this.database, profiles?: string[]): Promise<IPersonLimits> {
        const { defaultQuota, maxFile, maxLinks } = await this.read(database);
        const names = profiles ?? (await this.profiles(userId));
        const rows = await database.query<Limits & { own: boolean }>(
            `select true as own, quota, max_file as "maxFile", max_links as "maxLinks" from users where id = $1
             union all select false, quota, max_file, max_links from profiles where name = any($2::text[])`,
            [userId, names],
        );
        const own = rows.find((row) => row.own) ?? { quota: null, maxFile: null, maxLinks: null };

        return joinLimits(
            own,
            rows.filter((row) => !row.own),
            { quota: defaultQuota, maxFile, maxLinks },
        );
    }

    public async reserve(transaction: IDatabase, userId: string, size: number, profiles: string[]) {
        await transaction.query('select pg_advisory_xact_lock($1)', [LOCK]);

        const { quota, maxFile } = await this.limitsOf(userId, transaction, profiles);

        if (maxFile !== null && size > maxFile) {
            throw conflict('FILE_TOO_LARGE', 'This person can not upload such a big file');
        }

        if ((await this.usedBy(transaction, userId)) + size > quota) {
            throw conflict('QUOTA_EXCEEDED', 'There is no space left for this person');
        }

        const everybody = await this.read(transaction);

        if ((await this.usedOf(transaction)) + size > everybody.limit) {
            throw conflict('STORAGE_FULL', 'There is no space left for anybody');
        }
    }

    public limits() {
        return this.read(this.database);
    }

    public async setLimits(limits: StorageUpdate) {
        await this.database.transaction(async (transaction) => {
            for (const [key, value] of Object.entries(limits)) {
                // Without one there is no limit
                if (value === null) {
                    await transaction.query('delete from settings where key = $1', [key]);
                    continue;
                }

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

    private async usedBy(database: IDatabase, userId: string) {
        const [{ used }] = await database.query<{ used: number }>(
            `select ((select coalesce(sum(size), 0) from files where owner_id = $1)
                + (select coalesce(sum(size), 0) from uploads where owner_id = $1))::bigint as used`,
            [userId],
        );

        return used;
    }

    private async read(database: IDatabase): Promise<ILimits> {
        const rows = await database.query<{ key: string; value: number }>('select key, value from settings');
        const settings = new Map(rows.map(({ key, value }) => [key, value]));

        return {
            limit: settings.get('limit') ?? this.environment.storageLimit,
            defaultQuota: settings.get('defaultQuota') ?? this.environment.defaultQuota,
            maxFile: settings.get('maxFile') ?? null,
            maxLinks: settings.get('maxLinks') ?? null,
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
