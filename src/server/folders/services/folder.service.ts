import { inject, injectable } from 'inversify';
import { randomUUID } from 'node:crypto';

import { Folder, FolderCreate, FolderRule, FolderUpdate } from '../../../package';
import { folderFinder } from '../../../rules/folder-finder.function';
import { namedFolders, ruleTags, usersOfFolder, withSubfolders } from '../../../rules/named-folders.function';
import { RuleFolder } from '../../../rules/rule-folder.type';

import { conflict, HTTPError, notFound } from '../../crosscutting/common/errors/http-error';
import { toName } from '../../crosscutting/common/functions/to-name.function';
import { DatabaseTokens, IDatabase } from '../../crosscutting/database';
import { lockPerson } from '../../people/functions/lock-person.function';

import { checkFolders } from '../functions/check-folders.function';
import { folderCondition, unclassifiedCondition } from '../functions/folder-condition.function';
import { IFolderService } from '../interfaces/folder.service.interface';

type FolderRow = Omit<Folder, 'files'>;

const PROBLEMS = {
    FOLDER_CYCLE: 'It would need itself',
    RULE_TOO_LONG: 'It has too many conditions, with the ones of the folders it names',
};

@injectable()
export class FolderService implements IFolderService {
    constructor(@inject(DatabaseTokens.IDatabase) private readonly database: IDatabase) {}

    public async list(userId: string) {
        const [folders, groups, [others]] = await Promise.all([
            this.folders(this.database, userId),
            // The rules only look at the tags, and there are far fewer combinations of them than files
            this.database.query<{ tagIds: number[]; files: number }>(
                `select tag_ids as "tagIds", count(*)::int as files from files
                 where owner_id = $1 and ready and trashed_at is null group by tag_ids`,
                [userId],
            ),
            this.database.query<{ drafts: number; trash: number }>(
                // Apart, each one has its index
                `select (select count(*)::int from files where owner_id = $1 and not ready and trashed_at is null) as drafts,
                    (select count(*)::int from files where owner_id = $1 and trashed_at is not null) as trash`,
                [userId],
            ),
        ]);
        const foldersOf = folderFinder(folders);
        const counts = new Map<string, number>();
        let unclassified = 0;

        for (const { tagIds, files } of groups) {
            const inside = foldersOf(tagIds);

            inside.forEach((id) => counts.set(id, (counts.get(id) ?? 0) + files));
            unclassified += inside.size ? 0 : files;
        }

        return { folders: folders.map((row) => ({ ...row, files: counts.get(row.id) ?? 0 })), unclassified, ...others };
    }

    public async create(userId: string, { name, parentId, rule }: FolderCreate) {
        const folder = { id: randomUUID(), name: toName(name), parentId, rule };

        await this.database.transaction(async (transaction) => {
            await lockPerson(transaction, userId);
            await this.check(transaction, userId, folder);
            await transaction.query(
                'insert into folders (id, owner_id, parent_id, name, rule) values ($1, $2, $3, $4, $5::jsonb)',
                [folder.id, userId, parentId, folder.name, JSON.stringify(rule)],
            );
        });

        const { folders } = await this.list(userId);

        return folders.find(({ id }) => id === folder.id)!;
    }

    public async update(userId: string, id: string, { name, ...changes }: FolderUpdate) {
        await this.database.transaction(async (transaction) => {
            await lockPerson(transaction, userId);

            const before = (await this.folders(transaction, userId)).find((folder) => folder.id === id);

            if (!before) {
                throw notFound('Folder');
            }

            const folder = { ...before, ...changes, ...(name !== undefined && { name: toName(name) }) };

            await this.check(transaction, userId, folder);
            await transaction.query('update folders set parent_id = $2, name = $3, rule = $4::jsonb where id = $1', [
                id,
                folder.parentId,
                folder.name,
                JSON.stringify(folder.rule),
            ]);
        });
    }

    public async delete(userId: string, id: string) {
        await this.database.transaction(async (transaction) => {
            await lockPerson(transaction, userId);

            const folders = await this.folders(transaction, userId);

            if (!folders.some((folder) => folder.id === id)) {
                throw notFound('Folder');
            }

            const using = usersOfFolder(id, folders);

            if (using.length) {
                throw conflict('FOLDER_IN_USE', `Folders that need it: ${using.map(({ name }) => name).join(', ')}`);
            }

            // In one statement, so the parents can go with their children
            await transaction.query('delete from folders where id = any($1::uuid[])', [
                [...withSubfolders(id, folders)],
            ]);
        });
    }

    public async condition(userId: string, id: string | undefined, params: unknown[]) {
        const folders = new Map((await this.needed(userId, id)).map((folder) => [folder.id, folder]));

        if (!id) {
            return unclassifiedCondition(folders, params);
        }

        if (!folders.has(id)) {
            throw notFound('Folder');
        }

        return folderCondition(id, folders, params);
    }

    public async ruleCondition(userId: string, rule: FolderRule, params: unknown[]) {
        // As a folder at the root that nobody sees. No other one has an empty name
        const folder = { id: '', name: '', parentId: null, rule };
        // With only tags, the others have nothing to say, and there can be thousands
        const others = namedFolders(folder).length ? undefined : [];

        return folderCondition('', await this.check(this.database, userId, folder, others), params);
    }

    private folders(database: IDatabase, userId: string) {
        return database.query<FolderRow>(
            `select id, name, parent_id as "parentId", rule from folders where owner_id = $1 order by lower(name), id`,
            [userId],
        );
    }

    /** A folder and what it needs: its parents, and the ones that they name. Without it, the ones that are not in another */
    private needed(userId: string, id?: string) {
        return this.database.query<RuleFolder>(
            `with recursive needed as (
                select id, parent_id, rule from folders
                where owner_id = $1 and case when $2::uuid is null then parent_id is null else id = $2 end
                union
                select folders.id, folders.parent_id, folders.rule from needed join folders on folders.owner_id = $1
                    and folders.id = any(needed.parent_id
                        || array(select (jsonb_path_query(needed.rule, '$.**.folder') #>> '{}')::uuid))
             ) select id, parent_id as "parentId", rule from needed`,
            [userId, id ?? null],
        );
    }

    /** Whether a folder can be saved like this. Returns all of them, with it */
    private async check(database: IDatabase, userId: string, folder: FolderRow, known?: FolderRow[]) {
        const { id, name, parentId, rule } = folder;

        if (!rule.all.length && !rule.none.length) {
            throw new HTTPError(400, 'BAD_REQUEST', 'The rule has no conditions');
        }

        const others = (known ?? (await this.folders(database, userId))).filter((other) => other.id !== id);
        const all = new Map([...others, folder].map((one) => [one.id, one]));

        if (namedFolders(folder).some((named) => !all.has(named))) {
            throw notFound('Folder');
        }

        const tags = [...new Set(ruleTags(rule))];
        const owned = await database.query('select id from tags where owner_id = $1 and id = any($2::int[])', [
            userId,
            tags,
        ]);

        if (owned.length < tags.length) {
            throw notFound('Tag');
        }

        const same = (other: FolderRow) => other.parentId === parentId && other.name.toLowerCase() === name.toLowerCase();

        if (others.some(same)) {
            throw conflict('FOLDER_EXISTS', `There is already a folder "${name}" here`);
        }

        const problem = checkFolders(all);

        if (problem) {
            throw conflict(problem, PROBLEMS[problem]);
        }

        return all;
    }
}
