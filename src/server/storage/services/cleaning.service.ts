import { inject, injectable } from 'inversify';

import { CommonTokens, ILoggerService } from '../../crosscutting/common';
import { DatabaseTokens, IDatabase } from '../../crosscutting/database';

import { IBlobDeletionService, IBlockIo, ICleaningService } from '../interfaces';
import { StorageTokens } from '../storage.tokens';

/** An upload nobody continues gives its space back after this */
const UPLOAD_DAYS = 7;

/** What was saved a moment ago may not be in the database yet */
const ORPHAN_AGE = 24 * 60 * 60_000;

@injectable()
export class CleaningService implements ICleaningService {
    constructor(
        @inject(DatabaseTokens.IDatabase) private readonly database: IDatabase,
        @inject(StorageTokens.IBlockIo) private readonly blockIo: Pick<IBlockIo, 'info' | 'list'>,
        @inject(StorageTokens.IBlobDeletionService) private readonly deletions: IBlobDeletionService,
        @inject(CommonTokens.ILoggerService) private readonly loggerService: ILoggerService,
    ) {}

    public async run() {
        await this.uploads();
        await this.orphans();
        await this.deletions.run();
    }

    private async uploads() {
        await this.database.transaction(async (transaction) => {
            const old = await transaction.query<{ id: string }>(
                'select id from uploads where updated_at < now() - make_interval(days => $1) for update',
                [UPLOAD_DAYS],
            );
            const ids = old.map(({ id }) => id);
            const parts = await transaction.query<{ blob: string }>(
                'select blob_id as blob from upload_parts where upload_id = any($1)',
                [ids],
            );

            await this.deletions.add(
                transaction,
                parts.map(({ blob }) => blob),
            );
            await transaction.query('delete from uploads where id = any($1)', [ids]);

            if (ids.length) {
                this.loggerService.info('Old uploads deleted', { uploads: ids.length });
            }
        });
    }

    /**
     * A crash between Block IO and the database leaves a blob nobody knows. The loose parts are deleted. Whole files
     * are only counted: they would also look like this after restoring an old copy of the database, and then they are
     * the only thing left of them
     */
    private async orphans() {
        let after: string | undefined;
        let files = 0;

        do {
            const { data, next } = await this.blockIo.list(after);
            const unknown = await this.database.query<{ id: string }>(
                `select blob as id from unnest($1::text[]) as blob
                 where not exists (select from files where blob_id = blob)
                    and not exists (select from upload_parts where blob_id = blob)
                    and not exists (select from installers where blob_id = blob)
                    and not exists (select from blob_deletions where blob_id = blob)`,
                [data],
            );

            for (const { id } of unknown) {
                const { createdAt, metadata } = await this.blockIo.info(id);

                // Block IO can have things of others
                if (metadata['app'] !== 'vitral' || createdAt.getTime() > Date.now() - ORPHAN_AGE) {
                    continue;
                }

                if (metadata['kind'] === 'part') {
                    await this.deletions.add(this.database, [id]);
                } else {
                    files++;
                }
            }

            after = next;
        } while (after);

        if (files) {
            this.loggerService.warn('There are files in Block IO that are not in the database', { files });
        }
    }
}
