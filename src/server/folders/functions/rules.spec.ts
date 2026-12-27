import { ADA, addPeople, getDatabase } from '@mocks/database.mock';

import { RuleItem } from '../../../package';
import { folderFinder } from '../../../rules/folder-finder.function';
import { foldersOf } from '../../../rules/folders-of.function';
import { dependents, usersOfFolder, withSubfolders } from '../../../rules/named-folders.function';
import { RuleFolder } from '../../../rules/rule-folder.type';

import { checkFolders } from './check-folders.function';
import { folderCondition, unclassifiedCondition } from './folder-condition.function';

const tag = (id: number): RuleItem => ({ tag: id });
const inside = (id: string): RuleItem => ({ folder: id });
const folder = (id: string, all: RuleItem[][], none: RuleItem[] = [], parentId: string | null = null): RuleFolder => ({
    id,
    parentId,
    rule: { all: all.map((any) => ({ any })), none },
});
const toMap = (folders: RuleFolder[]) => new Map(folders.map((one) => [one.id, one]));

const [PHOTO, Y2025, Y2026, WORK, TRAVEL] = [1, 2, 3, 4, 5];

describe('Rules', () => {
    let database: Awaited<ReturnType<typeof getDatabase>>;

    /** Every file is called like its tags: `1,3` */
    const select = async (condition: (params: unknown[]) => string) => {
        const params: unknown[] = [];
        const sql = `select name from files where ${condition(params)} order by name`;

        return (await database.query<{ name: string }>(sql, params)).map(({ name }) => name);
    };
    const combinations = Array.from({ length: 64 }, (_, bits) =>
        [1, 2, 3, 4, 5, 6].filter((_tag, index) => bits & (1 << index)),
    );
    /** What the function of the browser says, for the same files */
    const evaluate = (folders: RuleFolder[], accept: (found: Set<string>) => boolean) =>
        combinations
            .filter((tags) => accept(foldersOf(tags, folders)))
            .map(String)
            .sort();

    beforeAll(async () => {
        database = await getDatabase();
        await addPeople(database);

        for (const tags of combinations) {
            await database.query(
                `insert into files (id, owner_id, name, original_name, size, blob_id, tag_ids)
                 values (gen_random_uuid(), $1, $2, $2, 1, 'blob', $3)`,
                [ADA, String(tags), tags],
            );
        }
    });
    afterAll(() => database.close());

    /** Both ways have to say the same, and what we expect of the tags */
    const expectFolder = async (id: string, folders: RuleFolder[], expected: (has: (tag: number) => boolean) => boolean) => {
        const names = combinations
            .filter((tags) => expected((one) => tags.includes(one)))
            .map(String)
            .sort();

        expect(evaluate(folders, (found) => found.has(id))).toStrictEqual(names);
        expect((await select((params) => folderCondition(id, toMap(folders), params))).sort()).toStrictEqual(names);
    };

    it('should meet every group, with one of each is enough, and no exclusion', async () => {
        const folders = [
            folder('private', [[tag(6)]]),
            folder('photos', [[tag(PHOTO)], [tag(Y2025), tag(Y2026)]], [inside('private'), tag(WORK)]),
        ];

        await expectFolder(
            'photos',
            folders,
            (has) => has(PHOTO) && (has(Y2025) || has(Y2026)) && !has(6) && !has(WORK),
        );
    });

    it('should accept only exclusions: everything but work', async () => {
        await expectFolder('rest', [folder('rest', [], [tag(WORK)])], (has) => !has(WORK));
    });

    it('should inherit the rules of every ancestor, at any depth', async () => {
        const folders = [
            folder('a', [[tag(PHOTO)]], [tag(WORK)]),
            folder('b', [[tag(TRAVEL)]], [], 'a'),
            folder('c', [[tag(Y2026)]], [], 'b'),
        ];

        await expectFolder('c', folders, (has) => has(PHOTO) && !has(WORK) && has(TRAVEL) && has(Y2026));
    });

    it('should name what a folder has, with what it inherits', async () => {
        const folders = [
            folder('a', [[tag(PHOTO)]]),
            folder('b', [[tag(TRAVEL)]], [], 'a'),
            folder('named', [[inside('b'), tag(WORK)]]),
            folder('left out', [[tag(PHOTO)]], [inside('b')]),
        ];

        await expectFolder('named', folders, (has) => (has(PHOTO) && has(TRAVEL)) || has(WORK));
        await expectFolder('left out', folders, (has) => has(PHOTO) && !has(TRAVEL));
    });

    it('should leave unclassified what is in no folder, also when it has tags', async () => {
        const folders = [folder('a', [[tag(PHOTO)]]), folder('b', [[tag(TRAVEL)]], [], 'a')];
        const unclassified = await select((params) => unclassifiedCondition(toMap(folders), params));

        expect(unclassified).toContain(String([TRAVEL]));
        expect(unclassified.sort()).toStrictEqual(evaluate(folders, (found) => !found.size));
        await expect(select((params) => unclassifiedCondition(new Map(), params))).resolves.toHaveLength(64);
    });

    it('should say the same in SQL and in the browser, with any rules', async () => {
        // Always the same ones: a failure can be repeated
        let seed = 7;
        const random = (max: number) => (seed = (seed * 48_271) % 2_147_483_647) % max;

        for (let round = 0; round < 40; round++) {
            const folders: RuleFolder[] = [];

            for (let index = 0; index < 6; index++) {
                const item = () =>
                    index && random(3) === 0 ? inside(`f${random(index)}`) : tag(1 + random(6));
                const items = (count: number) => Array.from({ length: count }, item);
                const all = Array.from({ length: random(3) }, () => items(1 + random(3)));
                const none = items(all.length ? random(3) : 1 + random(2));

                folders.push(folder(`f${index}`, all, none, index && random(2) ? `f${random(index)}` : null));
            }

            for (const { id } of folders) {
                const found = await select((params) => folderCondition(id, toMap(folders), params));
                expect(found.sort()).toStrictEqual(evaluate(folders, (inIt) => inIt.has(id)));
            }

            const rest = await select((params) => unclassifiedCondition(toMap(folders), params));
            expect(rest.sort()).toStrictEqual(evaluate(folders, (found) => !found.size));
        }
    });

    it('should look only at the folders that the tags open, with thousands of them', () => {
        let looked = 0;
        const folders = [folder('music', [[tag(1)]])];

        for (let index = 0; index < 2000; index++) {
            const artist = index % 500;

            if (index < 500) {
                folders.push(folder(`artist ${index}`, [[tag(1)], [tag(1000 + index)]], [], 'music'));
            }

            folders.push(folder(`album ${index}`, [[tag(10_000 + index)]], [], `artist ${artist}`));
        }

        const find = folderFinder(
            folders.map(({ rule, ...rest }) => ({
                ...rest,
                get rule() {
                    looked++;

                    return rule;
                },
            })),
        );
        looked = 0;

        expect([...find([1, 1007, 10_507])]).toStrictEqual(['music', 'artist 7', 'album 507']);
        expect(looked).toBe(3);
        // The album of someone else
        expect([...find([1, 1008, 10_507])]).toStrictEqual(['music', 'artist 8']);
    });

    describe('checkFolders', () => {
        it.each([
            ['itself', [folder('a', [[inside('a')]])]],
            ['itself as a parent', [folder('a', [[tag(1)]], [], 'a')]],
            ['its child', [folder('a', [[inside('b')]]), folder('b', [[tag(1)]], [], 'a')]],
            [
                'one that leaves it out, through another',
                [folder('a', [], [inside('b')]), folder('b', [[inside('c')]]), folder('c', [[tag(1)]], [], 'a')],
            ],
        ])('should find a folder that needs %s', (_, folders) => {
            expect(checkFolders(toMap(folders))).toBe('FOLDER_CYCLE');
        });

        it('should accept a folder that is named twice', () => {
            const folders = [
                folder('a', [[tag(1)]]),
                folder('b', [[inside('a')]], [], 'a'),
                folder('c', [[inside('a')], [inside('b')]]),
            ];

            expect(checkFolders(toMap(folders))).toBeUndefined();
        });

        it('should refuse rules that grow without end, and quickly', () => {
            const folders = Array.from({ length: 60 }, (_, index) =>
                folder(`f${index}`, index ? [[inside(`f${index - 1}`)], [inside(`f${index - 1}`)]] : [[tag(1)]]),
            );

            expect(checkFolders(toMap(folders))).toBe('RULE_TOO_LONG');
        });
    });

    it('should know who needs whom', () => {
        const folders = [
            folder('a', [[tag(1)]]),
            folder('b', [[tag(1)]], [], 'a'),
            folder('c', [[tag(1)]], [], 'b'),
            folder('d', [[inside('c')]]),
            folder('e', [[inside('b')]], [], 'b'),
        ];

        expect([...withSubfolders('a', folders)]).toStrictEqual(['a', 'b', 'c', 'e']);
        expect(usersOfFolder('a', folders).map(({ id }) => id)).toStrictEqual(['d']);
        expect(usersOfFolder('e', folders)).toStrictEqual([]);
        expect([...dependents('c', folders)]).toStrictEqual(['c', 'd']);
    });
});
