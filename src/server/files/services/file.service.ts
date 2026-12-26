import { inject, injectable } from 'inversify';

import { PART_SIZE } from '../../../transfer/protocol/parts.function';
import { signGrant } from '../../../transfer/protocol/grant-token.function';

import { CommonTokens, IEnvironmentService } from '../../crosscutting/common';
import { HTTPError, notFound } from '../../crosscutting/common/errors/http-error';
import { DatabaseTokens, IDatabase } from '../../crosscutting/database';
import { IBlobDeletionService, StorageTokens } from '../../storage';
import { grantExpiration } from '../../transfers/functions/grant-expiration.function';

import { FILE_COLUMNS, IFileRow, toFile } from '../functions/to-file.function';
import { IFileService } from '../interfaces/file.service.interface';

const PAGE = 100;

@injectable()
export class FileService implements IFileService {
    constructor(
        @inject(DatabaseTokens.IDatabase) private readonly database: IDatabase,
        @inject(StorageTokens.IBlobDeletionService) private readonly deletions: IBlobDeletionService,
        @inject(CommonTokens.IEnvironmentService)
        private readonly environment: Pick<IEnvironmentService, 'transferSecret'>,
    ) {}

    /** The cursor is the date, in microseconds, and the id: new files do not move the pages that are left */
    public async list(userId: string, { after, limit = PAGE }: { after?: string; limit?: number }) {
        const [, date, id] = /^(\d+)_([0-9a-f-]{36})$/.exec(after ?? '') ?? [];

        if (after && !id) {
            throw new HTTPError(400, 'BAD_REQUEST', '"after" is not of any page');
        }

        const rows = await this.database.query<IFileRow & { cursor: string }>(
            `select ${FILE_COLUMNS}, (extract(epoch from created_at) * 1000000)::bigint || '_' || id as cursor
             from files where owner_id = $1
                and ($2::bigint is null or (created_at, id) < (timestamptz 'epoch' + $2 * interval '1 microsecond', $3::uuid))
             order by created_at desc, id desc limit $4`,
            [userId, date ?? null, id ?? null, limit + 1],
        );
        const page = rows.slice(0, limit);

        return { data: page.map(toFile), ...(rows.length > limit && { next: page.at(-1)!.cursor }) };
    }

    public async delete(userId: string, id: string) {
        await this.database.transaction(async (transaction) => {
            const [file] = await transaction.query<{ blob: string }>(
                'delete from files where id = $1 and owner_id = $2 returning blob_id as blob',
                [id, userId],
            );

            if (!file) {
                throw notFound('File');
            }

            await this.deletions.add(transaction, [file.blob]);
        });
    }

    public async download(userId: string, id: string) {
        const [row] = await this.database.query<IFileRow & { blob: string }>(
            `select ${FILE_COLUMNS}, blob_id as blob from files where id = $1 and owner_id = $2`,
            [id, userId],
        );

        if (!row) {
            throw notFound('File');
        }

        const { blob, size } = row;
        const exp = grantExpiration();

        return {
            file: toFile(row),
            partSize: PART_SIZE,
            token: signGrant(
                { kind: 'download', user: userId, blob, size, partSize: PART_SIZE, exp },
                this.environment.transferSecret,
            ),
            expiresAt: new Date(exp * 1000).toISOString(),
        };
    }
}
