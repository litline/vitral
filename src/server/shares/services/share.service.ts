import { inject, injectable } from 'inversify';
import { randomUUID } from 'node:crypto';

import { Folder, Share, ShareCreate, ShareFile, ShareTarget, ShareUpdate } from '../../../package';

import { CommonTokens, IEnvironmentService } from '../../crosscutting/common';
import { conflict, HTTPError, notFound } from '../../crosscutting/common/errors/http-error';
import { toName } from '../../crosscutting/common/functions/to-name.function';
import { DatabaseTokens, IDatabase } from '../../crosscutting/database';
import { folderCondition } from '../../folders/functions/folder-condition.function';
import { lockPerson } from '../../people/functions/lock-person.function';

import { hashKey, newKey, seal, unseal } from '../functions/keys.function';
import { hashPassword } from '../functions/password.function';
import { placeIn } from '../functions/place-in.function';
import { BLOCKED, OPEN, VISIBLE } from '../functions/visible-files.function';
import { IShareService } from '../interfaces/share.service.interface';

/** Whoever opens the link receives the list of all of them */
const MAX_FILES = 10_000;

interface IShareRow {
    id: string;
    title: string;
    note: string;
    sealed: string;
    createdAt: Date;
    expiresAt: Date | null;
    expired: boolean;
    hasPassword: boolean;
    files: number;
    size: number;
    closedBy: 'claim' | 'admin' | null;
    closedReason: string | null;
}

interface IPicked {
    id: string;
    size: number;
    located: boolean;
    blocked: boolean;
    path: string[];
}

/** Links of each person. What is in one is written when it is created, so what a folder has later is not shared alone */
@injectable()
export class ShareService implements IShareService {
    constructor(
        @inject(DatabaseTokens.IDatabase) private readonly database: IDatabase,
        @inject(CommonTokens.IEnvironmentService)
        private readonly environment: Pick<IEnvironmentService, 'publicUrl' | 'transferSecret'>,
    ) {}

    public async list(userId: string, fileId?: string) {
        const rows = await this.rows(
            `s.owner_id = $1 and s.listed and ($2::uuid is null or (${OPEN} and exists (
                select from share_files sf join files f on f.id = sf.file_id
                where sf.share_id = s.id and sf.file_id = $2 and ${VISIBLE}
            )))`,
            [userId, fileId ?? null],
        );

        return rows.map((row) => this.toShare(row));
    }

    public async check(userId: string, target: ShareTarget) {
        const files = await this.pick(this.database, userId, target);
        const shared = files.filter(({ blocked }) => !blocked);

        return {
            files: shared.length,
            size: shared.reduce((sum, { size }) => sum + size, 0),
            located: shared.flatMap(({ id, located }) => (located ? id : [])),
            blocked: files.length - shared.length,
        };
    }

    public async create(userId: string, share: ShareCreate) {
        const { note = '', folderId, fileIds, password } = share;
        const id = randomUUID();
        const secret = newKey();
        const expiresAt = this.future(share.expiresAt);
        const title = toName(share.title);
        const hash = password ? await hashPassword(password) : null;

        await this.database.transaction(async (transaction) => {
            // Nobody takes the permission away meanwhile
            await lockPerson(transaction, userId);

            const [person] = await transaction.query<{ canShare: boolean }>(
                'select can_share as "canShare" from users where id = $1',
                [userId],
            );

            if (!person?.canShare) {
                throw conflict('SHARING_OFF', 'This person can not share');
            }

            const files = (await this.pick(transaction, userId, { folderId, fileIds })).filter(
                ({ blocked }) => !blocked,
            );

            if (!files.length) {
                throw conflict('NOTHING_TO_SHARE', 'There is nothing that can be shared');
            }

            if (files.length > MAX_FILES) {
                throw conflict('TOO_MANY_FILES', `A link has ${MAX_FILES} files at most`);
            }

            await transaction.query(
                `insert into shares
                    (id, owner_id, title, note, folder_id, secret_hash, secret_sealed, password_hash, expires_at)
                 values ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
                [
                    id,
                    userId,
                    title,
                    note.trim(),
                    folderId ?? null,
                    hashKey(secret),
                    seal(secret, this.environment.transferSecret),
                    hash,
                    expiresAt,
                ],
            );
            await transaction.query(
                `insert into share_files (share_id, file_id, path)
                 select $1, (one->>'id')::uuid, one->'path' from jsonb_array_elements($2::jsonb) as one`,
                [id, JSON.stringify(files.map((file) => ({ id: file.id, path: file.path })))],
            );
        });

        const [row] = await this.rows('s.id = $1', [id]);

        return this.toShare(row);
    }

    public async update(userId: string, id: string, { title, note, password, expiresAt }: ShareUpdate) {
        const hash = password ? await hashPassword(password) : null;
        const rows = await this.database.query(
            `update shares s set
                title = coalesce($3, title),
                note = coalesce($4, note),
                password_hash = case when $5 then $6 else password_hash end,
                attempts = case when $5 then 0 else attempts end,
                expires_at = case when $7 then $8::timestamptz else expires_at end
             where id = $1 and owner_id = $2 and listed and closed_at is null returning id`,
            [
                id,
                userId,
                title === undefined ? null : toName(title),
                note?.trim() ?? null,
                password !== undefined,
                hash,
                expiresAt !== undefined,
                expiresAt === undefined ? null : this.future(expiresAt),
            ],
        );

        if (!rows.length) {
            await this.own(userId, id);
            throw conflict('SHARE_CLOSED', 'Whoever administrates closed this link');
        }
    }

    public async close(userId: string, id: string) {
        const rows = await this.database.query(
            `update shares set listed = false, closed_at = coalesce(closed_at, now()), closed_by = coalesce(closed_by, 'owner')
             where id = $1 and owner_id = $2 and listed returning id`,
            [id, userId],
        );

        if (!rows.length) {
            throw notFound('Link');
        }
    }

    public async files(userId: string, id: string) {
        await this.own(userId, id);

        return this.database.query<ShareFile>(
            `select f.id, f.name, f.size, f.media_type as type, sf.path
             from share_files sf join files f on f.id = sf.file_id where sf.share_id = $1 and ${VISIBLE}`,
            [id],
        );
    }

    public async removeFiles(userId: string, id: string, fileIds: string[]) {
        await this.own(userId, id);

        const rows = await this.database.query(
            `update share_files set removed_at = now()
             where share_id = $1 and file_id = any($2::uuid[]) and removed_at is null returning file_id`,
            [id, fileIds],
        );

        if (!rows.length) {
            throw notFound('File');
        }
    }

    public async allow(userId: string, allowed: boolean) {
        await this.database.transaction(async (transaction) => {
            const rows = await transaction.query('update users set can_share = $2 where id = $1 returning id', [
                userId,
                allowed,
            ]);

            if (!rows.length) {
                throw notFound('Person');
            }

            if (!allowed) {
                await transaction.query(
                    `update shares set closed_at = now(), closed_by = 'admin' where owner_id = $1 and closed_at is null`,
                    [userId],
                );
            }
        });
    }

    private async own(userId: string, id: string) {
        const rows = await this.database.query('select from shares where id = $1 and owner_id = $2 and listed', [
            id,
            userId,
        ]);

        if (!rows.length) {
            throw notFound('Link');
        }
    }

    private async pick(database: IDatabase, userId: string, { folderId, fileIds }: ShareTarget): Promise<IPicked[]> {
        if (!folderId === !fileIds) {
            throw new HTTPError(400, 'BAD_REQUEST', 'Either a folder or some files');
        }

        const params: unknown[] = [userId];
        let place = (_tagIds: number[]): string[] => [];
        let condition: string;

        if (folderId) {
            const folders = await database.query<Folder>(
                'select id, name, parent_id as "parentId", rule from folders where owner_id = $1',
                [userId],
            );

            if (!folders.some(({ id }) => id === folderId)) {
                throw notFound('Folder');
            }

            condition = folderCondition(folderId, new Map(folders.map((folder) => [folder.id, folder])), params);
            place = placeIn(folderId, folders);
        } else {
            condition = `id = any($${params.push(fileIds)}::uuid[])`;
        }

        const files = await database.query<Omit<IPicked, 'path'> & { tagIds: number[] }>(
            `select id, size, tag_ids as "tagIds", location is not null as located, ${BLOCKED} as blocked
             from files f where owner_id = $1 and ready and trashed_at is null and ${condition}`,
            params,
        );

        if (fileIds && files.length < fileIds.length) {
            throw notFound('File');
        }

        return files.map(({ tagIds, ...file }) => ({ ...file, path: place(tagIds) }));
    }

    private future(date: string | null) {
        if (date === null) {
            return null;
        }

        const time = Date.parse(date);

        if (!(time > Date.now())) {
            throw new HTTPError(400, 'BAD_REQUEST', '"expiresAt" is not in the future');
        }

        return new Date(time);
    }

    private rows(condition: string, params: unknown[]) {
        return this.database.query<IShareRow>(
            `select s.id, title, note, secret_sealed as sealed, created_at as "createdAt", expires_at as "expiresAt",
                coalesce(expires_at <= now(), false) as expired, password_hash is not null as "hasPassword",
                inside.files, inside.size, closed_by as "closedBy", closed_reason as "closedReason"
             from shares s cross join lateral (
                select count(*)::int as files, coalesce(sum(f.size), 0)::bigint as size
                from share_files sf join files f on f.id = sf.file_id where sf.share_id = s.id and ${VISIBLE}
             ) as inside
             where ${condition} order by created_at desc, s.id`,
            params,
        );
    }

    private toShare({ sealed, createdAt, expiresAt, closedBy, closedReason, ...row }: IShareRow): Share {
        const secret = unseal(sealed, this.environment.transferSecret);

        return {
            ...row,
            createdAt: createdAt.toISOString(),
            ...(secret && { url: new URL(`/s/${row.id}#${secret}`, this.environment.publicUrl).href }),
            ...(expiresAt && { expiresAt: expiresAt.toISOString() }),
            ...(closedBy && { closed: { by: closedBy, ...(closedReason && { reason: closedReason }) } }),
        };
    }
}
