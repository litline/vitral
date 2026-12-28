import { ADA, addPeople, BOB, getDatabase } from '@mocks/database.mock';
import { getLoggerService } from '@mocks/logger-service.mock';
import { getGuard, serve } from '@mocks/serve.mock';

import { FilePage, FolderRule, RuleItem } from '../../package';
import { readGrant } from '../../transfer/protocol/grant-token.function';
import { PART_SIZE } from '../../transfer/protocol/parts.function';

import { FolderService } from '../folders/services/folder.service';
import { TagService } from '../tags/services/tag.service';

import { FilesController } from './controllers/files.controller';
import { TrashController } from './controllers/trash.controller';
import { LocationService } from './services/location.service';
import { FileService } from './services/file.service';
import { TrashService } from './services/trash.service';

const id = (number: number) => `dddddddd-0000-4000-8000-00000000000${number}`;

describe('Files', () => {
    let database: Awaited<ReturnType<typeof getDatabase>>;
    let call: Awaited<ReturnType<typeof serve>>['call'];
    let folders: FolderService;
    let trash: TrashService;
    const tags = { a: 0, b: 0, c: 0, bob: 0 };
    const deletions = { add: vi.fn(), run: vi.fn() };
    const blockIo = { join: vi.fn(), read: vi.fn(), upload: vi.fn() };

    const add = (number: number, owner = ADA, created = '2026-12-25 10:00:00.123456+00') =>
        database.query(
            `insert into files (id, owner_id, name, original_name, size, media_type, blob_id, created_at)
             values ($1, $2, $3, $3, 20, 'text/plain', $4, $5)`,
            [id(number), owner, `file ${number}`, `blob ${number}`, created],
        );

    beforeAll(async () => {
        database = await getDatabase();
        await addPeople(database);
        folders = new FolderService(database);
        const service = new TagService(database);

        for (const name of ['a', 'b', 'c'] as const) {
            tags[name] = (await service.create(ADA, { name, hue: 'blue' })).id;
        }

        tags.bob = (await service.create(BOB, { name: 'a', hue: 'blue' })).id;
    });
    afterAll(() => database.close());
    beforeEach(async () => {
        await database.query('truncate files, uploads, upload_parts, folders cascade');
        const service = new FileService(database, folders, { transferSecret: 'secret' });
        trash = new TrashService(database, deletions, getLoggerService());
        ({ call } = await serve({
            path: '',
            routes: [],
            subControllers: [
                new FilesController(service, trash, new LocationService(database, blockIo, deletions), getGuard()),
                new TrashController(trash, getGuard()),
            ],
        }));
    });

    it('should return only the ones of the user, the newest first and by pages', async () => {
        // The same microsecond: the id decides
        await add(1);
        await add(2);
        await add(3, ADA, '2026-12-25 10:00:00.123457+00');
        await add(4, BOB);

        const first = (await call('GET', '/files?limit=2')).body as FilePage;
        expect(first.data.map((file) => file.id)).toStrictEqual([id(3), id(2)]);
        expect(first.data[0]).toStrictEqual({
            id: id(3),
            name: 'file 3',
            size: 20,
            type: 'text/plain',
            createdAt: '2026-12-25T10:00:00.123Z',
            description: '',
            tagIds: [],
            ready: true,
            path: '',
            metadata: {},
            hasLocation: false,
        });

        const second = (await call('GET', `/files?limit=2&after=${first.next}`)).body as FilePage;
        expect(second.data.map((file) => file.id)).toStrictEqual([id(1)]);
        expect(second.next).toBeUndefined();
    });

    it('should begin at any position, and say how many there are', async () => {
        // The last one is the oldest
        await Promise.all([1, 2, 3, 4, 5].map((day) => add(day, ADA, `2026-12-${20 - day} 10:00:00+00`)));
        await add(6, BOB);
        await database.query('update files set trashed_at = now() where id = $1', [id(3)]);
        const page = async (query: string) => {
            const { data, total, offset, next } = (await call('GET', `/files?${query}`)).body as FilePage;

            return { ids: data.map((file) => file.id), total, offset, more: !!next };
        };
        const last = { ids: [id(4), id(5)], total: 4, offset: 2, more: false };

        await expect(page('limit=2&offset=2')).resolves.toStrictEqual(last);
        await expect(page('limit=2&offset=1')).resolves.toMatchObject({ ids: [id(2), id(4)], offset: 1, more: true });
        await expect(page('limit=2&offset=9')).resolves.toMatchObject({ ids: [], total: 4 });
        // The page where it is, whatever the position says
        await expect(page(`limit=2&around=${id(5)}`)).resolves.toStrictEqual(last);
        await expect(page(`limit=2&offset=2&around=${id(1)}`)).resolves.toMatchObject({ offset: 0 });
        // It is not there: in the trash, or of someone else
        await expect(page(`limit=2&offset=2&around=${id(3)}`)).resolves.toStrictEqual(last);
        await expect(page(`limit=2&around=${id(6)}`)).resolves.toMatchObject({ offset: 0, total: 4 });
        await expect(page(`in=trash&around=${id(3)}`)).resolves.toMatchObject({ ids: [id(3)], total: 1 });
        await expect(page(`limit=1&search=file&around=${id(2)}`)).resolves.toMatchObject({ offset: 1, total: 4 });
    });

    it.each([
        'limit=0',
        'limit=1001',
        'limit=a',
        'other=1',
        'after=nothing',
        'offset=-1',
        'around=nothing',
        `after=1_${id(1)}&offset=1`,
    ])('should refuse %s', async (query) => {
        await expect(call('GET', `/files?${query}`)).resolves.toMatchObject({ status: 400 });
    });

    describe('places', () => {
        const ids = async (query: string) =>
            ((await call('GET', `/files?${query}`)).body as FilePage).data.map((file) => file.id);

        beforeEach(async () => {
            await Promise.all([1, 2, 3, 4].map((number) => add(number)));
            await database.query('update files set tag_ids = $1 where id = $2', [[tags.a], id(1)]);
            await database.query('update files set ready = false, tag_ids = $1 where id = $2', [[tags.a], id(2)]);
        });

        it('should follow what a folder needs: its parents, and the ones that they name', async () => {
            const make = async (name: string, all: object[], none: object[] = [], parentId: string | null = null) =>
                (await folders.create(ADA, { name, parentId, rule: { all: [{ any: all }], none } as FolderRule })).id;
            await database.query('update files set tag_ids = $1 where id = $2', [[tags.a, tags.b], id(3)]);

            const a = await make('a', [{ tag: tags.a }]);
            const b = await make('b', [{ tag: tags.b }]);
            const named = await make('named', [{ folder: a }]);
            const child = await make('child', [{ folder: b }, { tag: tags.a }], [], named);
            const without = await make('without', [{ tag: tags.a }], [{ folder: b }], named);

            await expect(ids(`folder=${child}`)).resolves.toStrictEqual([id(3), id(1)]);
            await expect(ids(`folder=${without}`)).resolves.toStrictEqual([id(1)]);
            await expect(ids('in=unclassified')).resolves.toStrictEqual([id(4)]);
        });

        it('should show each file only where it is', async () => {
            const rule = { all: [{ any: [{ tag: tags.a }] }], none: [] };
            const folder = await folders.create(ADA, { name: 'a', parentId: null, rule });
            await call('POST', '/trash', { ids: [id(4)] });

            await expect(ids(`folder=${folder.id}`)).resolves.toStrictEqual([id(1)]);
            await expect(ids('in=unclassified')).resolves.toStrictEqual([id(3)]);
            await expect(ids('in=drafts')).resolves.toStrictEqual([id(2)]);
            await expect(ids('in=trash')).resolves.toStrictEqual([id(4)]);
            await expect(ids('')).resolves.toStrictEqual([id(3), id(1)]);
            await expect(call('GET', `/files?folder=${id(1)}`)).resolves.toMatchObject({ status: 404 });
            await expect(call('GET', `/files?in=trash&folder=${folder.id}`)).resolves.toMatchObject({ status: 400 });
        });

        it('should give the pages of the trash by the date of the trash', async () => {
            await call('POST', '/trash', { ids: [id(3)] });
            await database.query(`update files set trashed_at = now() - interval '1 day' where id = $1`, [id(3)]);
            await call('POST', '/trash', { ids: [id(1)] });

            const { data, next } = (await call('GET', '/files?in=trash&limit=1')).body as FilePage;
            expect(data[0]).toMatchObject({ id: id(1), trashedAt: expect.any(String) });
            await expect(ids(`in=trash&limit=1&after=${next}`)).resolves.toStrictEqual([id(3)]);
        });

        it('should give back a file as it was, and not let it change meanwhile', async () => {
            await call('POST', '/trash', { ids: [id(1), id(2)] });
            await expect(call('PATCH', '/files', { ids: [id(1)] })).resolves.toMatchObject({ status: 404 });
            await expect(call('POST', '/trash', { ids: [id(1)] })).resolves.toMatchObject({ status: 404 });

            await expect(call('POST', '/trash/restore', { ids: [id(1), id(2)] })).resolves.toMatchObject({
                status: 204,
            });
            const { data } = (await call('GET', '/files')).body as FilePage;
            expect(data.find((file) => file.id === id(1))).toMatchObject({ tagIds: [tags.a] });
            await expect(ids('in=drafts')).resolves.toStrictEqual([id(2)]);
        });

        it('should delete for ever only from the trash, and note its blob', async () => {
            await expect(call('DELETE', `/files/${id(1)}`)).resolves.toMatchObject({ status: 404 });
            await call('POST', '/trash', { ids: [id(1), id(2), id(3)] });

            await expect(call('DELETE', `/files/${id(1)}`)).resolves.toMatchObject({ status: 204 });
            expect(deletions.add).toHaveBeenLastCalledWith(expect.anything(), ['blob 1']);

            await add(5, BOB);
            await database.query('update files set trashed_at = now() where id = $1', [id(5)]);
            await expect(call('DELETE', '/trash')).resolves.toMatchObject({ status: 204 });
            expect(deletions.add.mock.lastCall![1].sort()).toStrictEqual(['blob 2', 'blob 3']);
            await expect(database.query('select id from files order by id')).resolves.toStrictEqual([
                { id: id(4) },
                { id: id(5) },
            ]);
        });

        it('should empty by itself what has been there for 30 days', async () => {
            await call('POST', '/trash', { ids: [id(1), id(2)] });
            await database.query(`update files set trashed_at = now() - interval '29 days' where id = $1`, [id(1)]);
            await database.query(`update files set trashed_at = now() - interval '31 days' where id = $1`, [id(2)]);
            await trash.expire();

            expect(deletions.add).toHaveBeenLastCalledWith(expect.anything(), ['blob 2']);
            await expect(ids('in=trash')).resolves.toStrictEqual([id(1)]);
        });
    });

    describe('changes', () => {
        const get = async (number: number) =>
            ((await call('GET', '/files')).body as FilePage).data.find((file) => file.id === id(number));

        it('should change one and leave it prepared', async () => {
            await add(1);
            await database.query('update files set ready = false');
            const changes = { ids: [id(1)], name: ' Atardecer ', description: 'En la playa\n', addTags: [tags.b, tags.a] };

            await expect(call('PATCH', '/files', changes)).resolves.toMatchObject({ status: 204 });
            await expect(get(1)).resolves.toMatchObject({
                name: 'Atardecer',
                description: 'En la playa',
                tagIds: [tags.a, tags.b],
                ready: true,
            });
        });

        it('should add and remove tags of many, without touching the rest', async () => {
            await add(1);
            await add(2);
            await call('PATCH', '/files', { ids: [id(1)], addTags: [tags.a, tags.c], description: 'Una' });
            await call('PATCH', '/files', { ids: [id(1), id(2)], addTags: [tags.b, tags.c], removeTags: [tags.a] });

            await expect(get(1)).resolves.toMatchObject({ tagIds: [tags.b, tags.c], name: 'file 1', description: 'Una' });
            await expect(get(2)).resolves.toMatchObject({ tagIds: [tags.b, tags.c] });
        });

        it('should also change one that is being uploaded', async () => {
            await database.query(
                `insert into uploads (id, owner_id, name, original_name, size, part_size)
                 values ($1, $2, 'IMG_1.jpg', 'IMG_1.jpg', 1, 1)`,
                [id(9), ADA],
            );
            await call('PATCH', '/files', { ids: [id(9)], name: 'Playa.jpg', addTags: [tags.a] });

            await expect(
                database.query('select name, original_name, tag_ids, ready from uploads'),
            ).resolves.toStrictEqual([
                { name: 'Playa.jpg', original_name: 'IMG_1.jpg', tag_ids: [tags.a], ready: true },
            ]);
        });

        it('should refuse what makes no sense', async () => {
            await add(1);
            await add(2);
            const both = [id(1), id(2)];

            await expect(call('PATCH', '/files', { ids: both, name: 'x' })).resolves.toMatchObject({ status: 400 });
            await expect(call('PATCH', '/files', { ids: [id(1)], name: ' ' })).resolves.toMatchObject({ status: 400 });
            await expect(call('PATCH', '/files', { ids: [] })).resolves.toMatchObject({ status: 400 });
            await expect(call('PATCH', '/files', { ids: both, addTags: [9999] })).resolves.toMatchObject({
                status: 404,
            });
            await expect(call('PATCH', '/files', { ids: both, addTags: [tags.bob] })).resolves.toMatchObject({
                status: 404,
            });
        });
    });

    describe('search', () => {
        const find = async (text: string, more = '') =>
            ((await call('GET', `/files?search=${encodeURIComponent(text)}${more}`)).body as FilePage).data
                .map((file) => file.name)
                .sort();

        beforeEach(async () => {
            for (const number of [1, 2, 3, 4, 5]) {
                await add(number, number === 5 ? BOB : ADA);
            }

            const change = (number: number, sql: string) =>
                database.query(`update files set ${sql} where id = $1`, [id(number)]);
            await change(1, `name = 'Atardecer.jpg', path = 'Fotos/Mérida', metadata = '{"camera": "Canon EOS R6"}'`);
            await change(2, `name = 'Hyperballad.mp3', metadata = '{"artist": "Björk"}', ready = false`);
            await change(3, `name = '100%_real.txt', description = 'Una TARDE en Mérida', tag_ids = '{${tags.b}}'`);
            await change(4, `name = 'atardecer viejo.jpg', trashed_at = now()`);
            await change(5, `name = 'Atardecer de Bob.jpg'`);
            await database.query(`update tags set name = 'Órbita' where id = $1`, [tags.b]);
        });

        it.each([
            ['ATARDECER', ['Atardecer.jpg']],
            // In its description and in the folders it came from
            ['merida', ['100%_real.txt', 'Atardecer.jpg']],
            ['mérida  canon', ['Atardecer.jpg']],
            // Also what is left to prepare
            ['bjork', ['Hyperballad.mp3']],
            ['orbita', ['100%_real.txt']],
            ['orbita canon', []],
            // They are not wildcards
            ['0%_r', ['100%_real.txt']],
            ['a%r', []],
        ])('should find %s', async (text, names) => {
            await expect(find(text)).resolves.toStrictEqual(names);
        });

        it('should look only in one place when it is said', async () => {
            await expect(find('atardecer', '&in=trash')).resolves.toStrictEqual(['atardecer viejo.jpg']);
            await expect(find('bjork', '&in=unclassified')).resolves.toStrictEqual([]);
        });
    });

    describe('rules', () => {
        const ask = async (body: object) => {
            const page = (await call('POST', '/files/search', body)).body as FilePage;

            return { ids: page.data.map((file) => file.id), next: page.next };
        };
        const all = (...items: RuleItem[]) => ({ all: items.map((item) => ({ any: [item] })), none: [] });

        beforeEach(async () => {
            for (const [number, tagIds] of [
                [1, [tags.a, tags.b]],
                [2, [tags.a]],
                [3, [tags.a, tags.b, tags.c]],
                [4, []],
            ] as const) {
                await add(number);
                await database.query('update files set tag_ids = $1 where id = $2', [tagIds, id(number)]);
            }
        });

        it('should find what is in a folder and also has a tag, without saving anything', async () => {
            const folder = await folders.create(ADA, { name: 'a', parentId: null, rule: all({ tag: tags.a }) });
            const rule = all({ folder: folder.id }, { tag: tags.b });

            await expect(ask({ rule })).resolves.toStrictEqual({ ids: [id(3), id(1)], next: undefined });
            await expect(ask({ rule: { ...rule, none: [{ tag: tags.c }] } })).resolves.toMatchObject({ ids: [id(1)] });
            await expect(ask({ rule, search: 'file 3' })).resolves.toMatchObject({ ids: [id(3)] });

            const first = await ask({ rule, limit: 1 });
            expect(first.ids).toStrictEqual([id(3)]);
            await expect(ask({ rule, limit: 1, after: first.next })).resolves.toStrictEqual({
                ids: [id(1)],
                next: undefined,
            });
            await expect(folders.list(ADA)).resolves.toMatchObject({ folders: [{ id: folder.id }] });
        });

        it('should leave out the trash, what is not prepared and what is of somebody else', async () => {
            await call('POST', '/trash', { ids: [id(1)] });
            await database.query('update files set ready = false where id = $1', [id(2)]);
            await add(5, BOB);

            await expect(ask({ rule: { all: [], none: [{ tag: tags.c }] } })).resolves.toMatchObject({ ids: [id(4)] });
            await expect(ask({ rule: all({ tag: tags.a }), search: 'file' })).resolves.toMatchObject({ ids: [id(3)] });
        });

        it('should refuse the rules that a folder could not have', async () => {
            const bobs = await folders.create(BOB, { name: 'b', parentId: null, rule: all({ tag: tags.bob }) });

            for (const [body, status] of [
                [{ rule: { all: [], none: [] } }, 400],
                [{ rule: { all: [{ any: [] }], none: [] } }, 400],
                [{}, 400],
                [{ rule: all({ tag: tags.a }), folder: id(1) }, 400],
                [{ rule: all({ tag: tags.a }), after: 'nothing' }, 400],
                [{ rule: all({ tag: tags.bob }) }, 404],
                [{ rule: all({ folder: bobs.id }) }, 404],
            ] as const) {
                await expect(call('POST', '/files/search', body)).resolves.toMatchObject({ status });
            }

            const items = Array.from({ length: 50 }, () => ({ tag: tags.a }));
            const rule = { all: Array.from({ length: 11 }, () => ({ any: items })), none: [] };
            await expect(call('POST', '/files/search', { rule })).resolves.toMatchObject({
                status: 409,
                body: { code: 'RULE_TOO_LONG' },
            });
        });
    });

    describe('location', () => {
        const SIZE = PART_SIZE + 10;
        const content = () => new Uint8Array(SIZE).fill(7);
        const remove = () => call('DELETE', `/files/${id(1)}/location`);

        beforeEach(async () => {
            await add(1);
            // Between the first part and the second
            const location = JSON.stringify([{ offset: PART_SIZE - 1, data: btoa('\0\0') }]);
            await database.query('update files set size = $1, location = $2::jsonb', [SIZE, location]);
            blockIo.read.mockImplementation(async (_, offset, length) => content().slice(offset, offset + length));
            blockIo.upload.mockResolvedValueOnce({ id: 'part 0' }).mockResolvedValueOnce({ id: 'part 1' });
            blockIo.join.mockResolvedValue({ id: 'clean' });
        });

        it('should write the file again without it, once', async () => {
            expect(((await call('GET', '/files')).body as FilePage).data[0].hasLocation).toBe(true);
            await expect(remove()).resolves.toMatchObject({ status: 204 });

            const [first, second] = blockIo.upload.mock.calls.map(([data]) => data as Uint8Array);
            expect([first.length, first.at(-2), first.at(-1)]).toStrictEqual([PART_SIZE, 7, 0]);
            expect([second.length, second[0], second[1]]).toStrictEqual([10, 0, 7]);
            expect(blockIo.join.mock.lastCall![0]).toStrictEqual(['part 0', 'part 1']);
            expect(deletions.add).toHaveBeenLastCalledWith(expect.anything(), ['part 0', 'part 1', 'blob 1']);
            await expect(database.query('select blob_id, location from files')).resolves.toStrictEqual([
                { blob_id: 'clean', location: null },
            ]);

            await expect(remove()).resolves.toMatchObject({ status: 204 });
            expect(blockIo.join).toHaveBeenCalledTimes(1);
        });

        it('should leave it as it was when Block IO fails, or when it goes to the trash meanwhile', async () => {
            blockIo.join.mockRejectedValueOnce(new Error('down'));
            await expect(remove()).resolves.toMatchObject({ status: 503 });

            blockIo.upload.mockResolvedValue({ id: 'part' });
            blockIo.join.mockImplementationOnce(async () => {
                await database.query('update files set trashed_at = now()');
                return { id: 'late' };
            });
            await expect(remove()).resolves.toMatchObject({ status: 409 });
            expect(deletions.add).toHaveBeenLastCalledWith(expect.anything(), ['part', 'part', 'late']);
            await expect(database.query('select blob_id from files')).resolves.toStrictEqual([{ blob_id: 'blob 1' }]);
            await expect(remove()).resolves.toMatchObject({ status: 404 });
        });
    });

    it('should give permission to download it', async () => {
        await add(1);
        const { body } = await call('POST', `/files/${id(1)}/download`);

        expect(body).toMatchObject({ file: { name: 'file 1' }, partSize: 16_777_216 });
        expect(readGrant(body.token, 'secret')).toMatchObject({
            kind: 'download',
            blob: 'blob 1',
            user: ADA,
            size: 20,
        });
    });

    it('should not know the files of someone else', async () => {
        await add(4, BOB);

        await expect(call('PATCH', '/files', { ids: [id(4)] })).resolves.toMatchObject({ status: 404 });
        await expect(call('POST', '/trash', { ids: [id(4)] })).resolves.toMatchObject({ status: 404 });
        await database.query('update files set trashed_at = now()');
        await expect(call('POST', '/trash/restore', { ids: [id(4)] })).resolves.toMatchObject({ status: 404 });
        await expect(call('DELETE', `/files/${id(4)}`)).resolves.toMatchObject({ status: 404 });
        await expect(call('POST', `/files/${id(4)}/download`)).resolves.toMatchObject({ status: 404 });
        await expect(call('DELETE', '/files/nothing')).resolves.toMatchObject({ status: 400 });
        await expect(database.query('select id from files')).resolves.toHaveLength(1);
        expect(deletions.add).not.toHaveBeenCalledWith(expect.anything(), ['blob 4']);
    });

    it('should need permission', async () => {
        const closed = await serve(new FilesController({} as never, {} as never, {} as never, getGuard(['use'])));

        await expect(closed.call('GET', '/files')).resolves.toMatchObject({ status: 403 });
    });
});
