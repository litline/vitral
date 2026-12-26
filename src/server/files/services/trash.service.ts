import { inject, injectable } from 'inversify';

import { CommonTokens, ILoggerService } from '../../crosscutting/common';
import { notFound } from '../../crosscutting/common/errors/http-error';
import { DatabaseTokens, IDatabase } from '../../crosscutting/database';
import { IBlobDeletionService, StorageTokens } from '../../storage';

import { ITrashService } from '../interfaces/trash.service.interface';

const DAYS = 30;

@injectable()
export class TrashService implements ITrashService {
    constructor(
        @inject(DatabaseTokens.IDatabase) private readonly database: IDatabase,
        @inject(StorageTokens.IBlobDeletionService) private readonly deletions: IBlobDeletionService,
        @inject(CommonTokens.ILoggerService) private readonly loggerService: ILoggerService,
    ) {}

    public add(userId: string, ids: string[]) {
        return this.mark('now()', 'trashed_at is null', userId, ids);
    }

    public restore(userId: string, ids: string[]) {
        return this.mark('null', 'trashed_at is not null', userId, ids);
    }

    public async delete(userId: string, id: string) {
        if (!(await this.remove('owner_id = $1 and id = $2', [userId, id]))) {
            throw notFound('File');
        }
    }

    public async empty(userId: string) {
        await this.remove('owner_id = $1', [userId]);
    }

    public async expire() {
        const files = await this.remove('trashed_at < now() - make_interval(days => $1)', [DAYS]);

        if (files) {
            this.loggerService.info('Old files of the trash deleted', { files });
        }
    }

    private async mark(value: string, before: string, userId: string, ids: string[]) {
        const changed = await this.database.query(
            `update files set trashed_at = ${value} where owner_id = $1 and id = any($2::uuid[]) and ${before} returning id`,
            [userId, ids],
        );

        if (!changed.length) {
            throw notFound('File');
        }
    }

    /** Only what is in the trash */
    private remove(condition: string, params: unknown[]) {
        return this.database.transaction(async (transaction) => {
            const files = await transaction.query<{ blob: string }>(
                `delete from files where trashed_at is not null and ${condition} returning blob_id as blob`,
                params,
            );

            await this.deletions.add(
                transaction,
                files.map(({ blob }) => blob),
            );

            return files.length;
        });
    }
}
