import { inject, injectable } from 'inversify';

import { CommonTokens, ILoggerService } from '../../crosscutting/common';
import { DatabaseTokens, IDatabase } from '../../crosscutting/database';

import { IBlobDeletionService, IBlockIo } from '../interfaces';
import { StorageTokens } from '../storage.tokens';

const BATCH = 100;

@injectable()
export class BlobDeletionService implements IBlobDeletionService {
    constructor(
        @inject(DatabaseTokens.IDatabase) private readonly database: IDatabase,
        @inject(StorageTokens.IBlockIo) private readonly blockIo: Pick<IBlockIo, 'delete'>,
        @inject(CommonTokens.ILoggerService) private readonly loggerService: ILoggerService,
    ) {}

    public async add(transaction: IDatabase, blobIds: string[]) {
        await transaction.query(
            'insert into blob_deletions (blob_id) select unnest($1::text[]) on conflict do nothing',
            [blobIds],
        );
    }

    public async run() {
        let deleted = 0;
        let due: { id: string }[];

        do {
            // The next attempt is noted before trying: another server will not take it meanwhile
            due = await this.database.query<{ id: string }>(
                `update blob_deletions set attempts = attempts + 1,
                    next_attempt_at = now() + make_interval(mins => least(power(2, attempts)::int, 1440))
                 where blob_id in (
                    select blob_id from blob_deletions where next_attempt_at <= now()
                    order by next_attempt_at limit $1 for update skip locked
                 ) returning blob_id as id`,
                [BATCH],
            );

            for (const { id } of due) {
                try {
                    await this.blockIo.delete(id);
                    await this.database.query('delete from blob_deletions where blob_id = $1', [id]);
                    deleted++;
                } catch (error) {
                    this.loggerService.warn('Blob could not be deleted', { blob: id, error });
                }
            }
        } while (due.length === BATCH);

        return deleted;
    }
}
