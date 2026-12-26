import { inject, injectable } from 'inversify';
import { randomUUID } from 'node:crypto';

import { Upload, UploadCreate, VitralFile } from '../../../package';
import { signGrant } from '../../../transfer/protocol/grant-token.function';
import { PART_SIZE, partCount, partLength } from '../../../transfer/protocol/parts.function';

import { CommonTokens, IEnvironmentService } from '../../crosscutting/common';
import { conflict, HTTPError, notFound, unavailable } from '../../crosscutting/common/errors/http-error';
import { DatabaseTokens, IDatabase } from '../../crosscutting/database';
import { FILE_COLUMNS, IFileRow, toFile } from '../../files/functions/to-file.function';
import { IQuotaService, PeopleTokens } from '../../people';
import { IBlobDeletionService, IBlockIo, StorageTokens } from '../../storage';
import { grantExpiration } from '../../transfers/functions/grant-expiration.function';

import { IUploadPart, IUploadService } from '../interfaces/upload.service.interface';

interface IUploadRow {
    id: string;
    name: string;
    size: number;
    partSize: number;
    createdAt: Date;
    parts: number[];
}

const COLUMNS = `id, name, size, part_size as "partSize", created_at as "createdAt",
    array(select number from upload_parts where upload_id = uploads.id order by number) as parts`;

@injectable()
export class UploadService implements IUploadService {
    constructor(
        @inject(DatabaseTokens.IDatabase) private readonly database: IDatabase,
        @inject(PeopleTokens.IQuotaService) private readonly quotaService: Pick<IQuotaService, 'reserve'>,
        @inject(StorageTokens.IBlockIo) private readonly blockIo: Pick<IBlockIo, 'join' | 'upload'>,
        @inject(StorageTokens.IBlobDeletionService) private readonly deletions: IBlobDeletionService,
        @inject(CommonTokens.IEnvironmentService)
        private readonly environment: Pick<IEnvironmentService, 'transferSecret'>,
    ) {}

    public async create(userId: string, { name, size, type = '', modifiedAt }: UploadCreate) {
        const row = await this.database.transaction(async (transaction) => {
            // Without a date it could be another file with the same name and size
            const [same] = await transaction.query<IUploadRow>(
                `select ${COLUMNS} from uploads
                 where owner_id = $1 and original_name = $2 and size = $3 and modified_at = $4 limit 1`,
                [userId, name, size, modifiedAt ?? null],
            );

            if (same) {
                return same;
            }

            await this.quotaService.reserve(transaction, userId, size);
            const [created] = await transaction.query<IUploadRow>(
                `insert into uploads (id, owner_id, name, original_name, size, media_type, modified_at, part_size)
                 values ($1, $2, $3, $3, $4, $5, $6, $7) returning ${COLUMNS}`,
                [randomUUID(), userId, name, size, type, modifiedAt ?? null, PART_SIZE],
            );

            return created;
        });

        return this.toUpload(userId, row);
    }

    public async list(userId: string) {
        const rows = await this.database.query<IUploadRow>(
            `select ${COLUMNS} from uploads where owner_id = $1 order by created_at desc`,
            [userId],
        );

        return rows.map((row) => this.toUpload(userId, row));
    }

    public async get(userId: string, id: string) {
        const [row] = await this.database.query<IUploadRow>(
            `select ${COLUMNS} from uploads where id = $1 and owner_id = $2`,
            [id, userId],
        );

        if (!row) {
            throw notFound('Upload');
        }

        return this.toUpload(userId, row);
    }

    public async cancel(userId: string, id: string) {
        await this.database.transaction(async (transaction) => {
            const [row] = await transaction.query('select from uploads where id = $1 and owner_id = $2 for update', [
                id,
                userId,
            ]);

            if (!row) {
                throw notFound('Upload');
            }

            await this.forget(transaction, id);
        });
    }

    public async complete(userId: string, id: string): Promise<VitralFile> {
        return this.database.transaction(async (transaction) => {
            // Locked: no part arrives and nobody else completes it meanwhile
            const [upload] = await transaction.query<{ name: string; size: number; partSize: number }>(
                'select name, size, part_size as "partSize" from uploads where id = $1 and owner_id = $2 for update',
                [id, userId],
            );

            if (!upload) {
                const [file] = await transaction.query<IFileRow>(
                    `select ${FILE_COLUMNS} from files where id = $1 and owner_id = $2`,
                    [id, userId],
                );

                if (!file) {
                    throw notFound('Upload');
                }

                return toFile(file);
            }

            const parts = await transaction.query<{ blob: string }>(
                'select blob_id as blob from upload_parts where upload_id = $1 order by number',
                [id],
            );

            if (parts.length !== partCount(upload.size, upload.partSize)) {
                throw conflict('PARTS_MISSING', `Only ${parts.length} parts have arrived`);
            }

            const blob = await this.join(
                parts.map((part) => part.blob),
                { app: 'vitral', kind: 'file', id, owner: userId, name: upload.name, date: new Date().toISOString() },
            );

            if (blob.size !== upload.size) {
                throw new HTTPError(500, 'INTERNAL_SERVER_ERROR', `The file has ${blob.size} bytes`);
            }

            const [file] = await transaction.query<IFileRow>(
                `insert into files
                    (id, owner_id, name, size, media_type, modified_at, description, tag_ids, ready, blob_id)
                 select id, owner_id, name, size, media_type, modified_at, description, tag_ids, ready, $2
                 from uploads where id = $1
                 returning ${FILE_COLUMNS}`,
                [id, blob.id],
            );
            await this.forget(transaction, id);

            return toFile(file);
        });
    }

    public async addPart(id: string, { number, blob, size, sha256 }: IUploadPart) {
        return this.database.transaction(async (transaction) => {
            const [upload] = await transaction.query<{ size: number; partSize: number }>(
                `update uploads set updated_at = now() where id = $1 returning size, part_size as "partSize"`,
                [id],
            );

            if (!upload) {
                throw notFound('Upload');
            }

            if (size === 0 || size !== partLength(upload.size, upload.partSize, number)) {
                throw new HTTPError(400, 'BAD_REQUEST', `Part ${number} can not have ${size} bytes`);
            }

            const [before] = await transaction.query<{ blob: string; sha256: string }>(
                'select blob_id as blob, sha256 from upload_parts where upload_id = $1 and number = $2',
                [id, number],
            );

            // The answer was lost, and the browser sent it again
            if (before?.sha256 === sha256) {
                return false;
            }

            // Another content: the file changed before it finished. The last one counts
            if (before) {
                await this.deletions.add(transaction, [before.blob]);
            }

            await transaction.query(
                `insert into upload_parts (upload_id, number, blob_id, sha256) values ($1, $2, $3, $4)
                 on conflict (upload_id, number) do update set blob_id = excluded.blob_id, sha256 = excluded.sha256`,
                [id, number, blob, sha256],
            );

            return true;
        });
    }

    private async join(parts: string[], metadata: object) {
        try {
            return await (parts.length
                ? this.blockIo.join(parts, metadata)
                : // An empty file
                  this.blockIo.upload(new Uint8Array(0), metadata));
        } catch (cause) {
            throw Object.assign(unavailable('Block IO'), { cause });
        }
    }

    /** The upload and its parts. The file, if there is one, has its own blob */
    private async forget(transaction: IDatabase, id: string) {
        const parts = await transaction.query<{ blob: string }>(
            'delete from upload_parts where upload_id = $1 returning blob_id as blob',
            [id],
        );

        await this.deletions.add(
            transaction,
            parts.map(({ blob }) => blob),
        );
        await transaction.query('delete from uploads where id = $1', [id]);
    }

    private toUpload(user: string, { createdAt, ...row }: IUploadRow): Upload {
        const { id, size, partSize } = row;
        const exp = grantExpiration();

        return {
            ...row,
            createdAt: createdAt.toISOString(),
            token: signGrant({ kind: 'upload', user, upload: id, size, partSize, exp }, this.environment.transferSecret),
            expiresAt: new Date(exp * 1000).toISOString(),
        };
    }
}
