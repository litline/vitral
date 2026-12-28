import { inject, injectable } from 'inversify';

import { FilesQuery, FilesSearch, FilesUpdate } from '../../../package';
import { signGrant } from '../../../transfer/protocol/grant-token.function';

import { CommonTokens, IEnvironmentService } from '../../crosscutting/common';
import { HTTPError, notFound } from '../../crosscutting/common/errors/http-error';
import { toName } from '../../crosscutting/common/functions/to-name.function';
import { DatabaseTokens, IDatabase } from '../../crosscutting/database';
import { FoldersTokens, IFolderService } from '../../folders';
import { lockPerson } from '../../people/functions/lock-person.function';
import { grantExpiration } from '../../transfers/functions/grant-expiration.function';

import { checkTags } from '../functions/check-tags.function';
import { FILE_COLUMNS, IFileRow, toFile } from '../functions/to-file.function';
import { PLAIN_NAME, toWords } from '../functions/to-words.function';
import { IDownloadOptions, IFileService } from '../interfaces/file.service.interface';

const PAGE = 100;

/** Files of a place, in its order */
interface IChosen {
    column: string;
    where: string;
    params: unknown[];
}

@injectable()
export class FileService implements IFileService {
    constructor(
        @inject(DatabaseTokens.IDatabase) private readonly database: IDatabase,
        @inject(FoldersTokens.IFolderService) private readonly folderService: Pick<IFolderService, 'condition' | 'ruleCondition'>,
        @inject(CommonTokens.IEnvironmentService)
        private readonly environment: Pick<IEnvironmentService, 'transferSecret'>,
    ) {}

    /**
     * The cursor is the date, in microseconds, and the id: new files do not move the pages that are left. By position,
     * they do, but it can begin anywhere
     */
    public async list(userId: string, query: FilesQuery & Partial<FilesSearch>) {
        const { after, around, limit = PAGE, offset = 0, in: place, folder, rule, search } = query;
        const [, date, id] = /^(\d+)_([0-9a-f-]{36})$/.exec(after ?? '') ?? [];

        if (after && !id) {
            throw new HTTPError(400, 'BAD_REQUEST', '"after" is not of any page');
        }

        const params: unknown[] = [userId];
        const trash = place === 'trash';
        const column = trash ? 'trashed_at' : 'created_at';
        const conditions = ['owner_id = $1', trash ? 'trashed_at is not null' : 'trashed_at is null'];

        // Whoever looks for something may have left it to prepare
        if (!trash && (place || folder || rule || !search)) {
            conditions.push(place === 'drafts' ? 'not ready' : 'ready');
        }

        if (folder || place === 'unclassified') {
            conditions.push(await this.folderService.condition(userId, folder, params));
        }

        if (rule) {
            conditions.push(await this.folderService.ruleCondition(userId, rule, params));
        }

        for (const word of toWords(search ?? '')) {
            const like = `$${params.push(`%${word.replace(/[\\%_]/g, '\\$&')}%`)}`;

            conditions.push(`(search_text like ${like} or tag_ids && array(
                select id from tags where owner_id = $1 and ${PLAIN_NAME} like ${like}
            ))`);
        }

        const chosen: IChosen = { column, where: conditions.join(' and '), params };
        const next = params.length + 1;

        if (after) {
            return this.page(
                {
                    ...chosen,
                    where: `${chosen.where} and (${column}, id) <
                        (timestamptz 'epoch' + $${next}::bigint * interval '1 microsecond', $${next + 1}::uuid)`,
                    params: [...params, date, id],
                },
                limit,
            );
        }

        const index = around && (await this.indexOf(around, chosen));
        const from = typeof index === 'number' ? index - (index % limit) : offset;
        const [page, [{ total }]] = await Promise.all([
            this.page(chosen, limit, from),
            this.database.query<{ total: number }>(
                `select count(*)::int as total from files where ${chosen.where}`,
                params,
            ),
        ]);

        return { ...page, total, offset: from };
    }

    private async page({ column, where, params }: IChosen, limit: number, offset = 0) {
        const next = params.length + 1;
        const rows = await this.database.query<IFileRow & { cursor: string }>(
            `select ${FILE_COLUMNS}, (extract(epoch from ${column}) * 1000000)::bigint || '_' || id as cursor
             from files join (
                -- Only the ids: far from the start, the ones before them are counted without being read
                select id from files where ${where} order by ${column} desc, id desc limit $${next} offset $${next + 1}
             ) as page using (id) order by ${column} desc, id desc`,
            [...params, limit + 1, offset],
        );
        const page = rows.slice(0, limit);

        return { data: page.map(toFile), ...(rows.length > limit && { next: page.at(-1)!.cursor }) };
    }

    /** How many there are before it. Nothing, if it is not one of them */
    private async indexOf(id: string, { column, where, params }: IChosen): Promise<number | undefined> {
        const [found] = await this.database.query<{ index: number }>(
            `select (
                select count(*)::int from files where ${where} and (${column}, id) > (one.moment, one.itself)
             ) as index
             from (
                select ${column} as moment, id as itself from files where ${where} and id = $${params.length + 1}
             ) as one`,
            [...params, id],
        );

        return found?.index;
    }

    public async update(userId: string, changes: FilesUpdate) {
        const { ids, name, description, addTags = [], removeTags = [] } = changes;

        if (ids.length > 1 && (name !== undefined || description !== undefined)) {
            throw new HTTPError(400, 'BAD_REQUEST', 'The name and the description are only for one file');
        }

        await this.database.transaction(async (transaction) => {
            // No tag is deleted meanwhile
            await lockPerson(transaction, userId);
            await checkTags(transaction, userId, addTags);

            let changed = 0;

            // First the uploads: one that finishes meanwhile is already a file for the second
            for (const [table, condition] of [
                ['uploads', 'true'],
                ['files', 'trashed_at is null'],
            ]) {
                const rows = await transaction.query(
                    `update ${table} set
                        name = coalesce($3, name),
                        description = coalesce($4, description),
                        tag_ids = array(
                            select distinct tag from unnest(tag_ids || $5::int[]) as tag
                            where tag <> all($6::int[]) order by tag
                        ),
                        ready = true
                     where owner_id = $1 and id = any($2::uuid[]) and ${condition} returning id`,
                    [
                        userId,
                        ids,
                        name === undefined ? null : toName(name),
                        description?.trim() ?? null,
                        addTags,
                        removeTags,
                    ],
                );

                changed += rows.length;
            }

            if (!changed) {
                throw notFound('File');
            }
        });
    }

    public async download(userId: string, id: string, { actor, partSize }: IDownloadOptions) {
        const [row] = await this.database.query<IFileRow & { blob: string }>(
            `select ${FILE_COLUMNS}, blob_id as blob from files where id = $1 and owner_id = $2`,
            [id, userId],
        );

        if (!row) {
            throw notFound('File');
        }

        const { blob, size } = row;
        const exp = grantExpiration(actor);

        return {
            file: toFile(row),
            partSize,
            token: signGrant(
                { kind: 'download', user: actor, blob, size, partSize, exp },
                this.environment.transferSecret,
            ),
            expiresAt: new Date(exp * 1000).toISOString(),
        };
    }
}
