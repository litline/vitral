import { inject, injectable } from 'inversify';
import { randomUUID } from 'node:crypto';

import { FilePatch, Upload, UploadCreate, UploadsKnown, VitralFile } from '../../../package';
import { signGrant } from '../../../transfer/protocol/grant-token.function';
import { PART_SIZE, partCount, partLength } from '../../../transfer/protocol/parts.function';

import { CommonTokens, IEnvironmentService } from '../../crosscutting/common';
import { conflict, HTTPError, notFound, unavailable } from '../../crosscutting/common/errors/http-error';
import { toName } from '../../crosscutting/common/functions/to-name.function';
import { DatabaseTokens, IDatabase } from '../../crosscutting/database';
import { checkTags } from '../../files/functions/check-tags.function';
import { FILE_COLUMNS, IFileRow, toFile } from '../../files/functions/to-file.function';
import { IQuotaService, PeopleTokens } from '../../people';
import { lockPerson } from '../../people/functions/lock-person.function';
import { IBlobDeletionService, IBlockIo, StorageTokens } from '../../storage';
import { grantExpiration } from '../../transfers/functions/grant-expiration.function';

import { IUploadPart, IUploadService } from '../interfaces/upload.service.interface';

interface IUploadRow {
    id: string;
    name: string;
    size: number;
    partSize: number;
    originalName: string;
    path: string;
    location: FilePatch[] | null;
    modifiedAt: Date | null;
    createdAt: Date;
    parts: number[];
    moving: boolean;
}

/** Longer than what a slow connection takes to send a part. Later, whoever was sending it has gone */
const QUIET = '10 minutes';

const COLUMNS = `id, name, size, part_size as "partSize", created_at as "createdAt", original_name as "originalName",
    path, location, modified_at as "modifiedAt",
    updated_at > now() - interval '${QUIET}' as moving,
    array(select number from upload_parts where upload_id = uploads.id order by number) as parts`;

/** Always in order and only once: it is how the files are grouped to count them */
const toTags = (ids: number[] = []) => [...new Set(ids)].sort((a, b) => a - b);

@injectable()
export class UploadService implements IUploadService {
    constructor(
        @inject(DatabaseTokens.IDatabase) private readonly database: IDatabase,
        @inject(PeopleTokens.IQuotaService) private readonly quotaService: Pick<IQuotaService, 'profiles' | 'reserve'>,
        @inject(StorageTokens.IBlockIo) private readonly blockIo: Pick<IBlockIo, 'join' | 'upload'>,
        @inject(StorageTokens.IBlobDeletionService) private readonly deletions: IBlobDeletionService,
        @inject(CommonTokens.IEnvironmentService)
        private readonly environment: Pick<IEnvironmentService, 'transferSecret'>,
    ) {}

    public async create(userId: string, file: UploadCreate, actor = userId) {
        const { name, size, type = '', modifiedAt, path = '', metadata = {}, location, prepared } = file;
        const places = location?.length ? location : null;
        const profiles = await this.quotaService.profiles(userId);

        const row = await this.database.transaction(async (transaction) => {
            // No tag is deleted meanwhile
            await lockPerson(transaction, userId);

            if (prepared) {
                await checkTags(transaction, userId, prepared.tagIds);
            }

            // Without a date it could be another file with the same name and size
            const [same] = await transaction.query<IUploadRow>(
                `select ${COLUMNS} from uploads
                 where owner_id = $1 and original_name = $2 and size = $3 and modified_at = $4 and path = $5 limit 1`,
                [userId, name, size, modifiedAt ?? null, path],
            );

            if (same) {
                return this.goOn(transaction, same, places, prepared);
            }

            await this.quotaService.reserve(transaction, userId, size, profiles);
            const [created] = await transaction.query<IUploadRow>(
                `insert into uploads (id, owner_id, name, original_name, size, media_type, modified_at, part_size, path,
                    metadata, location, description, tag_ids, ready)
                 values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, $11::jsonb, $12, $13, $14)
                 returning ${COLUMNS}`,
                [
                    randomUUID(),
                    userId,
                    prepared?.name === undefined ? name : toName(prepared.name),
                    name,
                    size,
                    type,
                    modifiedAt ?? null,
                    PART_SIZE,
                    path,
                    JSON.stringify(metadata),
                    places && JSON.stringify(places),
                    prepared?.description?.trim() ?? '',
                    toTags(prepared?.tagIds),
                    !!prepared,
                ],
            );

            return created;
        });

        return this.toUpload(actor, row);
    }

    public async known(userId: string, files: UploadsKnown['files']) {
        const rows = await this.database.query<{ position: number }>(
            `select position::int - 1 as position
             from unnest($2::text[], $3::text[], $4::bigint[], $5::timestamptz[]) with ordinality
                as wanted (path, name, size, modified_at, position)
             where exists (
                select from files where owner_id = $1 and trashed_at is null and original_name = wanted.name
                    and files.size = wanted.size and files.path = wanted.path
                    and files.modified_at = wanted.modified_at
             ) order by position`,
            [
                userId,
                files.map(({ path }) => path),
                files.map(({ name }) => name),
                files.map(({ size }) => size),
                files.map(({ modifiedAt }) => modifiedAt),
            ],
        );

        return rows.map(({ position }) => position);
    }

    public async list(userId: string, actor = userId) {
        const rows = await this.database.query<IUploadRow>(
            `select ${COLUMNS} from uploads where owner_id = $1 order by created_at desc`,
            [userId],
        );

        return rows.map((row) => this.toUpload(actor, row));
    }

    public async get(userId: string, id: string, actor = userId) {
        const [row] = await this.database.query<IUploadRow>(
            `select ${COLUMNS} from uploads where id = $1 and owner_id = $2`,
            [id, userId],
        );

        if (!row) {
            throw notFound('Upload');
        }

        return this.toUpload(actor, row);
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
                    (id, owner_id, name, original_name, size, media_type, modified_at, description, tag_ids, ready, path,
                    metadata, location, blob_id)
                 select id, owner_id, name, original_name, size, media_type, modified_at, description, tag_ids, ready,
                    path, metadata, location, $2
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

    /** The same file, that was left halfway. The user may have changed its mind about something meanwhile */
    private async goOn(
        transaction: IDatabase,
        row: IUploadRow,
        location: FilePatch[] | null,
        prepared: UploadCreate['prepared'],
    ) {
        // The parts that say where it was made are not the same with it as without it
        if (!row.location !== !location) {
            const parts = (row.location ?? location)!.flatMap(({ offset, data }) => {
                const end = offset + Buffer.byteLength(data, 'base64') - 1;

                return [Math.floor(offset / row.partSize), Math.floor(end / row.partSize)];
            });
            const old = await transaction.query<{ blob: string }>(
                'delete from upload_parts where upload_id = $1 and number = any($2::int[]) returning blob_id as blob',
                [row.id, parts],
            );

            await this.deletions.add(
                transaction,
                old.map(({ blob }) => blob),
            );
        }

        const [changed] = await transaction.query<IUploadRow>(
            `update uploads set location = $2::jsonb, name = coalesce($3, name), description = coalesce($4, description),
                tag_ids = array(select distinct tag from unnest(tag_ids || $5::int[]) as tag order by tag),
                ready = ready or $6, updated_at = now()
             where id = $1 returning ${COLUMNS}`,
            [
                row.id,
                location && JSON.stringify(location),
                prepared?.name === undefined ? null : toName(prepared.name),
                prepared?.description?.trim() ?? null,
                toTags(prepared?.tagIds),
                !!prepared,
            ],
        );

        return changed;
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

    private toUpload(user: string, { createdAt, modifiedAt, location: _, ...row }: IUploadRow): Upload {
        const { id, size, partSize } = row;
        const exp = grantExpiration(user);

        return {
            ...row,
            createdAt: createdAt.toISOString(),
            ...(modifiedAt && { modifiedAt: modifiedAt.toISOString() }),
            token: signGrant({ kind: 'upload', user, upload: id, size, partSize, exp }, this.environment.transferSecret),
            expiresAt: new Date(exp * 1000).toISOString(),
        };
    }
}
