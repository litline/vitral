import { inject, injectable } from 'inversify';

import { FolderRule, Hue, Tag, TagCreate, TagUpdate } from '../../../package';
import { ruleTags } from '../../../rules/named-folders.function';

import { toName } from '../../crosscutting/common/functions/to-name.function';
import { conflict, notFound } from '../../crosscutting/common/errors/http-error';
import { DatabaseTokens, IDatabase } from '../../crosscutting/database';
import { lockPerson } from '../../people/functions/lock-person.function';

import { ITagService } from '../interfaces/tag.service.interface';

/** Without a color, nobody has chosen it */
type ITagRow = Omit<Tag, 'hue'> & { hue: Hue | null };

const toTag = ({ hue, ...tag }: ITagRow): Tag => ({ ...tag, ...(hue && { hue }) });

@injectable()
export class TagService implements ITagService {
    constructor(@inject(DatabaseTokens.IDatabase) private readonly database: IDatabase) {}

    public async list(userId: string) {
        const rows = await this.database.query<ITagRow>(
            `with used as (
                select tag, count(*)::int as files from files, unnest(tag_ids) as tag
                where owner_id = $1 and trashed_at is null group by tag
             )
             select id, name, hue, coalesce(files, 0) as files from tags left join used on tag = id
             where owner_id = $1 order by lower(name)`,
            [userId],
        );

        return rows.map(toTag);
    }

    public async create(userId: string, { name, hue }: TagCreate) {
        return this.database.transaction(async (transaction) => {
            await lockPerson(transaction, userId);
            await this.checkName(transaction, userId, toName(name));

            const [tag] = await transaction.query<Omit<ITagRow, 'files'>>(
                'insert into tags (owner_id, name, hue) values ($1, $2, $3) returning id, name, hue',
                [userId, toName(name), hue ?? null],
            );

            return toTag({ ...tag, files: 0 });
        });
    }

    public async update(userId: string, id: number, { name, hue }: TagUpdate) {
        await this.database.transaction(async (transaction) => {
            await lockPerson(transaction, userId);

            if (name !== undefined) {
                await this.checkName(transaction, userId, toName(name), id);
            }

            const changed = await transaction.query(
                `update tags set name = coalesce($3, name), hue = case when $5 then $4 else hue end
                 where id = $2 and owner_id = $1 returning id`,
                [userId, id, name === undefined ? null : toName(name), hue ?? null, hue !== undefined],
            );

            if (!changed.length) {
                throw notFound('Tag');
            }
        });
    }

    public async delete(userId: string, ids: number[]) {
        await this.database.transaction(async (transaction) => {
            await lockPerson(transaction, userId);

            const deleted = await transaction.query(
                'delete from tags where id = any($2::int[]) and owner_id = $1 returning id',
                [userId, ids],
            );

            if (!deleted.length) {
                throw notFound('Tag');
            }

            const gone = new Set(ids);
            const folders = await transaction.query<{ name: string; rule: FolderRule }>(
                'select name, rule from folders where owner_id = $1 order by lower(name)',
                [userId],
            );
            const using = folders.filter(({ rule }) => ruleTags(rule).some((id) => gone.has(id)));

            // Without it, a rule could let more files in. This undoes the deletion too
            if (using.length) {
                throw conflict('TAG_IN_USE', `Folders that need it: ${using.map(({ name }) => name).join(', ')}`);
            }

            // First the uploads: one that finishes meanwhile is already a file for the second
            for (const table of ['uploads', 'files']) {
                await transaction.query(
                    `update ${table} set tag_ids = array(
                        select tag from unnest(tag_ids) as tag where tag <> all($2::int[]) order by tag
                     )
                     where owner_id = $1 and tag_ids && $2::int[]`,
                    [userId, ids],
                );
            }
        });
    }

    private async checkName(transaction: IDatabase, userId: string, name: string, id = 0) {
        const [same] = await transaction.query(
            'select id from tags where owner_id = $1 and lower(name) = lower($2) and id <> $3',
            [userId, name, id],
        );

        if (same) {
            throw conflict('TAG_EXISTS', `There is already a tag "${name}"`);
        }
    }
}
