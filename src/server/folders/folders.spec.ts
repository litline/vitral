import { ADA, addPeople, BOB, getDatabase } from '@mocks/database.mock';
import { getGuard, serve } from '@mocks/serve.mock';

import { Folder, FolderRule, Library, Tag } from '../../package';

import { TagsController } from '../tags/controllers/tags.controller';
import { TagService } from '../tags/services/tag.service';

import { FoldersController } from './controllers/folders.controller';
import { FolderService } from './services/folder.service';

const ruleOf = (...tags: number[]): FolderRule => ({ all: tags.map((tag) => ({ any: [{ tag }] })), none: [] });

describe('Tags and folders', () => {
    let database: Awaited<ReturnType<typeof getDatabase>>;
    let call: Awaited<ReturnType<typeof serve>>['call'];

    const newTag = async (name: string) => (await call('POST', '/tags', { name, hue: 'blue' })).body as Tag;
    const newFolder = async (name: string, rule: FolderRule, parentId: string | null = null) =>
        (await call('POST', '/folders', { name, parentId, rule })).body as Folder;
    const library = async () => (await call('GET', '/folders')).body as Library;
    const addFile = (tagIds: number[], fields = 'true, null', owner = ADA) =>
        database.query(
            `insert into files (id, owner_id, name, original_name, size, blob_id, tag_ids, ready, trashed_at)
             values (gen_random_uuid(), $1, 'file', 'file', 1, 'blob', $2, ${fields})`,
            [owner, tagIds],
        );
    const tagsOfFiles = async () =>
        (await database.query<{ tagIds: number[] }>('select tag_ids as "tagIds" from files')).map(({ tagIds }) => tagIds);

    beforeAll(async () => {
        database = await getDatabase();
        await addPeople(database);
    });
    afterAll(() => database.close());
    beforeEach(async () => {
        await database.query('truncate files, uploads, upload_parts, folders, tags cascade');
        const folders = new FoldersController(new FolderService(database), getGuard());
        const tags = new TagsController(new TagService(database), getGuard());
        ({ call } = await serve({ path: '', routes: [], subControllers: [folders, tags] }));
    });

    describe('tags', () => {
        it('should create, change and list them by name, with their files', async () => {
            const travel = await newTag('  viaje   largo ');
            const photo = await newTag('Foto');
            await addFile([travel.id]);
            await addFile([travel.id], 'true, now()');

            await expect(
                call('PATCH', `/tags/${travel.id}`, { name: 'viaje', hue: 'red' }),
            ).resolves.toMatchObject({ status: 204 });
            expect((await call('GET', '/tags')).body).toStrictEqual([
                { id: photo.id, name: 'Foto', hue: 'blue', files: 0 },
                { id: travel.id, name: 'viaje', hue: 'red', files: 1 },
            ]);
        });

        it('should let a tag be without a color, and choose it or forget it later', async () => {
            const { body } = await call('POST', '/tags', { name: 'disco' });
            expect(body).toStrictEqual({ id: body.id, name: 'disco', files: 0 });

            const change = async (changes: object) => {
                await expect(call('PATCH', `/tags/${body.id}`, changes)).resolves.toMatchObject({ status: 204 });

                return ((await call('GET', '/tags')).body as Tag[])[0].hue;
            };
            await expect(change({ hue: 'pink' })).resolves.toBe('pink');
            await expect(change({ name: 'discos' })).resolves.toBe('pink');
            await expect(change({ hue: null })).resolves.toBeUndefined();
        });

        it('should not have two with the same name, whatever the capital letters', async () => {
            const photo = await newTag('Foto');
            const other = await newTag('otra');

            await expect(call('POST', '/tags', { name: 'FOTO ', hue: 'blue' })).resolves.toMatchObject({
                status: 409,
                body: { code: 'TAG_EXISTS' },
            });
            await expect(call('PATCH', `/tags/${other.id}`, { name: 'foto' })).resolves.toMatchObject({ status: 409 });
            await expect(call('PATCH', `/tags/${photo.id}`, { name: 'foto' })).resolves.toMatchObject({ status: 204 });
        });

        it('should take a deleted one off its files, also from the trash and what is being uploaded', async () => {
            const [a, b] = [await newTag('a'), await newTag('b')];
            await addFile([a.id, b.id]);
            await addFile([a.id], 'true, now()');
            await database.query(
                `insert into uploads (id, owner_id, name, original_name, size, part_size, tag_ids)
                 values (gen_random_uuid(), $1, 'u', 'u', 1, 1, $2)`,
                [ADA, [a.id]],
            );

            await expect(call('DELETE', `/tags/${a.id}`)).resolves.toMatchObject({ status: 204 });
            await expect(tagsOfFiles()).resolves.toStrictEqual([[b.id], []]);
            await expect(database.query('select tag_ids from uploads')).resolves.toStrictEqual([{ tag_ids: [] }]);
        });

        it('should delete many at once or, when a folder needs one, none', async () => {
            const [a, b, c] = [await newTag('a'), await newTag('b'), await newTag('c')];
            await addFile([a.id, b.id, c.id]);
            await addFile([b.id]);
            await newFolder('C', { all: [{ any: [{ tag: c.id }] }], none: [] });
            const remove = (...ids: number[]) => call('POST', '/tags/delete', { ids });

            await expect(remove(a.id, c.id)).resolves.toMatchObject({ status: 409, body: { code: 'TAG_IN_USE' } });
            expect((await call('GET', '/tags')).body).toHaveLength(3);
            // Another device may have deleted some of them
            await expect(remove(a.id, b.id, 999)).resolves.toMatchObject({ status: 204 });
            await expect(tagsOfFiles()).resolves.toStrictEqual([[c.id], []]);
            await expect(remove(a.id)).resolves.toMatchObject({ status: 404 });
            await expect(remove()).resolves.toMatchObject({ status: 400 });
        });

        it('should not delete one that a folder needs, also to leave files out', async () => {
            const [a, b] = [await newTag('a'), await newTag('b')];
            await addFile([a.id]);
            await newFolder('Todo menos', { all: [{ any: [{ tag: b.id }] }], none: [{ tag: a.id }] });

            const { status, body } = await call('DELETE', `/tags/${a.id}`);
            expect(status).toBe(409);
            expect(body).toMatchObject({ code: 'TAG_IN_USE', reason: expect.stringContaining('Todo menos') });
            await expect(tagsOfFiles()).resolves.toStrictEqual([[a.id]]);
            expect((await call('GET', '/tags')).body).toHaveLength(2);
        });

        it.each([
            ['PATCH', '/tags/999', { name: 'x' }, 404],
            ['DELETE', '/tags/999', undefined, 404],
            ['DELETE', '/tags/0', undefined, 400],
            ['DELETE', '/tags/9999999999', undefined, 400],
            ['PATCH', '/tags/1', {}, 400],
            ['POST', '/tags', { name: '   ', hue: 'blue' }, 400],
            ['POST', '/tags', { name: 'x', hue: 'sky' }, 400],
        ])('should refuse %s %s %j', async (method, path, body, status) => {
            await expect(call(method, path, body)).resolves.toMatchObject({ status });
        });
    });

    describe('folders', () => {
        it('should count what each one has, what is in none, and the rest of the places', async () => {
            const [photo, travel] = [await newTag('foto'), await newTag('viaje')];
            const photos = await newFolder('Fotos', ruleOf(photo.id));
            await newFolder('Viajes', ruleOf(travel.id), photos.id);
            await addFile([photo.id]);
            await addFile([photo.id, travel.id]);
            // With tags, and still in no folder
            await addFile([travel.id]);
            await addFile([photo.id], 'false, null');
            await addFile([photo.id], 'true, now()');
            await addFile([photo.id], 'false, now()');
            await addFile([photo.id], 'true, null', BOB);

            const { folders, ...rest } = await library();
            expect(folders.map(({ name, files, parentId }) => [name, files, parentId])).toStrictEqual([
                ['Fotos', 2, null],
                ['Viajes', 1, photos.id],
            ]);
            expect(rest).toStrictEqual({ unclassified: 1, drafts: 1, trash: 2 });
        });

        it('should answer the new one with its files, and change only what is asked', async () => {
            const photo = await newTag('foto');
            await addFile([photo.id]);
            const folder = await newFolder(' Fotos  mías ', ruleOf(photo.id));
            expect(folder).toMatchObject({ name: 'Fotos mías', parentId: null, files: 1 });

            await call('PATCH', `/folders/${folder.id}`, { name: 'Otras' });
            expect((await library()).folders).toStrictEqual([{ ...folder, name: 'Otras' }]);
        });

        it('should move them, but not inside of themselves', async () => {
            const { id: tag } = await newTag('a');
            const parent = await newFolder('Arriba', ruleOf(tag));
            const child = await newFolder('Abajo', ruleOf(tag), parent.id);

            await expect(call('PATCH', `/folders/${parent.id}`, { parentId: child.id })).resolves.toMatchObject({
                status: 409,
                body: { code: 'FOLDER_CYCLE' },
            });
            const rule = { all: [{ any: [{ folder: child.id }] }], none: [] };
            await expect(call('PATCH', `/folders/${parent.id}`, { rule })).resolves.toMatchObject({ status: 409 });
            await expect(call('PATCH', `/folders/${child.id}`, { parentId: null })).resolves.toMatchObject({
                status: 204,
            });
            // Now it can
            await expect(call('PATCH', `/folders/${parent.id}`, { rule })).resolves.toMatchObject({ status: 204 });
        });

        it('should not have two with the same name in the same place', async () => {
            const { id: tag } = await newTag('a');
            const folder = await newFolder('Fotos', ruleOf(tag));

            await expect(
                call('POST', '/folders', { name: 'fotos', parentId: null, rule: ruleOf(tag) }),
            ).resolves.toMatchObject({ status: 409, body: { code: 'FOLDER_EXISTS' } });
            await expect(newFolder('Fotos', ruleOf(tag), folder.id)).resolves.toMatchObject({ name: 'Fotos' });
        });

        it('should delete the subfolders too, and never the files', async () => {
            const { id: tag } = await newTag('a');
            await addFile([tag]);
            const parent = await newFolder('Arriba', ruleOf(tag));
            const child = await newFolder('Abajo', ruleOf(tag), parent.id);
            await newFolder('Más abajo', { all: [{ any: [{ folder: child.id }] }], none: [] }, child.id);

            await expect(call('DELETE', `/folders/${parent.id}`)).resolves.toMatchObject({ status: 204 });
            await expect(library()).resolves.toStrictEqual({ folders: [], unclassified: 1, drafts: 0, trash: 0 });
        });

        it('should not delete one that another names, and say which', async () => {
            const { id: tag } = await newTag('a');
            const parent = await newFolder('Arriba', ruleOf(tag));
            const child = await newFolder('Abajo', ruleOf(tag), parent.id);
            await newFolder('Usa', { all: [], none: [{ folder: child.id }] });

            const { status, body } = await call('DELETE', `/folders/${parent.id}`);
            expect(status).toBe(409);
            expect(body).toMatchObject({ code: 'FOLDER_IN_USE', reason: expect.stringContaining('Usa') });
            expect((await library()).folders).toHaveLength(3);
        });

        it('should refuse rules without conditions, or with something that is not there', async () => {
            const { id: tag } = await newTag('a');
            const nobody = 'cccccccc-0000-4000-8000-000000000003';
            const save = (rule: object, parentId: string | null = null) =>
                call('POST', '/folders', { name: 'x', parentId, rule });

            await expect(save({ all: [], none: [] })).resolves.toMatchObject({ status: 400 });
            await expect(save({ all: [{ any: [] }], none: [] })).resolves.toMatchObject({ status: 400 });
            await expect(save({ all: [{ any: [{ tag, folder: nobody }] }], none: [] })).resolves.toMatchObject({
                status: 400,
            });
            await expect(save(ruleOf(tag + 100))).resolves.toMatchObject({ status: 404 });
            await expect(save({ all: [], none: [{ folder: nobody }] })).resolves.toMatchObject({ status: 404 });
            await expect(save(ruleOf(tag), nobody)).resolves.toMatchObject({ status: 404 });
            await expect(call('PATCH', `/folders/${nobody}`, { name: 'x' })).resolves.toMatchObject({ status: 404 });
            await expect(call('DELETE', `/folders/${nobody}`)).resolves.toMatchObject({ status: 404 });
        });

        it('should know nothing of someone else', async () => {
            const service = new FolderService(database);
            const [theirs] = await database.query<{ id: number }>(
                `insert into tags (owner_id, name, hue) values ($1, 'foto', 'blue') returning id`,
                [BOB],
            );
            const folder = await service.create(BOB, { name: 'De Bob', parentId: null, rule: ruleOf(theirs.id) });

            await expect(library()).resolves.toMatchObject({ folders: [] });
            expect((await call('GET', '/tags')).body).toStrictEqual([]);
            await expect(call('DELETE', `/folders/${folder.id}`)).resolves.toMatchObject({ status: 404 });
            await expect(call('DELETE', `/tags/${theirs.id}`)).resolves.toMatchObject({ status: 404 });
            await expect(
                call('POST', '/folders', { name: 'x', parentId: null, rule: ruleOf(theirs.id) }),
            ).resolves.toMatchObject({ status: 404 });
        });
    });
});
