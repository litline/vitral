import { ADA, addPeople, BOB, getDatabase } from '@mocks/database.mock';
import { getGuard, serve } from '@mocks/serve.mock';

import { readGrant } from '../../transfer/protocol/grant-token.function';
import { PART_SIZE } from '../../transfer/protocol/parts.function';

import { QuotaService } from '../people/services/quota.service';
import { IBlockIo } from '../storage';
import { BlobDeletionService } from '../storage/services/blob-deletion.service';

import { UploadsController } from './controllers/uploads.controller';
import { UploadService } from './services/upload.service';

const SIZE = PART_SIZE * 2 + 5;
const file = { name: 'vídeo.mp4', size: SIZE, type: 'video/mp4', modifiedAt: '2026-12-25T10:00:00.000Z' };

describe('Uploads', () => {
    let database: Awaited<ReturnType<typeof getDatabase>>;
    let service: UploadService;
    let call: Awaited<ReturnType<typeof serve>>['call'];
    const blockIo = {
        delete: vi.fn<IBlockIo['delete']>(),
        join: vi.fn<IBlockIo['join']>(),
        upload: vi.fn<IBlockIo['upload']>(),
    };

    const part = (upload: string, number: number, blob = `part ${number}`, sha256 = `hash ${number}`) =>
        service.addPart(upload, { number, blob, sha256, size: number === 2 ? 5 : PART_SIZE });
    const pending = async () =>
        (await database.query<{ id: string }>('select blob_id as id from blob_deletions order by 1')).map(
            ({ id }) => id,
        );

    beforeAll(async () => {
        database = await getDatabase();
        await addPeople(database);
    });
    afterAll(() => database.close());
    beforeEach(async () => {
        await database.query('truncate files, uploads, upload_parts, blob_deletions cascade');
        blockIo.join.mockResolvedValue({ id: 'whole', size: SIZE, createdAt: '' });
        service = new UploadService(
            database,
            new QuotaService(database, { profiles: async () => [] }, { defaultQuota: SIZE * 2, storageLimit: SIZE * 3 }),
            blockIo,
            new BlobDeletionService(database, blockIo, { warn: vi.fn() } as never),
            { transferSecret: 'secret' },
        );
        ({ call } = await serve(new UploadsController(service, getGuard())));
    });

    it('should reserve the space and give permission to upload', async () => {
        const { status, body } = await call('POST', '/uploads', file);

        expect(status).toBe(201);
        expect(body).toMatchObject({ name: file.name, size: SIZE, partSize: PART_SIZE, parts: [] });
        expect(readGrant(body.token, 'secret')).toMatchObject({ kind: 'upload', upload: body.id, user: ADA });
        await call('POST', '/uploads', { ...file, name: 'b' });
        await expect(call('POST', '/uploads', { ...file, name: 'c', size: 1 })).resolves.toMatchObject({
            status: 409,
            body: { code: 'QUOTA_EXCEEDED' },
        });
        await expect(call('GET', '/uploads')).resolves.toMatchObject({ body: [{ name: 'b' }, { name: file.name }] });
    });

    it('should say whether something has arrived lately, from any device', async () => {
        const { id } = await service.create(ADA, file);
        await expect(call('GET', '/uploads')).resolves.toMatchObject({ body: [{ id, moving: true }] });

        await database.query(`update uploads set updated_at = now() - interval '11 minutes'`);
        await expect(call('GET', '/uploads')).resolves.toMatchObject({ body: [{ id, moving: false }] });
        await part(id, 0);
        await expect(call('GET', '/uploads')).resolves.toMatchObject({ body: [{ id, moving: true }] });
    });

    it('should go on with the same file, but not with one that changed', async () => {
        const first = await service.create(ADA, file);
        await part(first.id, 1);

        await expect(service.create(ADA, file)).resolves.toMatchObject({ id: first.id, parts: [1] });
        const { id } = await service.create(ADA, { ...file, size: 1 });
        expect(id).not.toBe(first.id);
        await expect(service.create(BOB, { ...file, size: 1 })).resolves.not.toMatchObject({ id });
    });

    it('should join the parts in order, once', async () => {
        const { id } = await service.create(ADA, file);
        await part(id, 2);
        await part(id, 0);
        await expect(call('POST', `/uploads/${id}/complete`)).resolves.toMatchObject({
            status: 409,
            body: { code: 'PARTS_MISSING' },
        });
        await part(id, 1);

        const { status, body } = await call('POST', `/uploads/${id}/complete`);

        expect(status).toBe(200);
        expect(body).toMatchObject({ id, name: file.name, size: SIZE, type: file.type, modifiedAt: file.modifiedAt });
        expect(blockIo.join.mock.calls[0][0]).toStrictEqual(['part 0', 'part 1', 'part 2']);
        await expect(pending()).resolves.toStrictEqual(['part 0', 'part 1', 'part 2']);
        await expect(database.query('select * from uploads')).resolves.toStrictEqual([]);

        // The answer was lost
        await expect(call('POST', `/uploads/${id}/complete`)).resolves.toMatchObject({ status: 200, body });
        expect(blockIo.join).toHaveBeenCalledTimes(1);
    });

    it('should keep what was prepared meanwhile, and still recognise the file', async () => {
        const { id } = await service.create(ADA, file);
        await part(id, 0);
        await database.query(
            `update uploads set name = 'Playa', description = 'Una tarde', tag_ids = '{7}', ready = true where id = $1`,
            [id],
        );
        await expect(service.create(ADA, file)).resolves.toMatchObject({ id, parts: [0] });
        await part(id, 1);
        await part(id, 2);

        await expect(service.complete(ADA, id)).resolves.toMatchObject({
            name: 'Playa',
            description: 'Una tarde',
            tagIds: [7],
            ready: true,
        });
    });

    it('should keep everything when Block IO fails', async () => {
        const { id } = await service.create(ADA, file);
        await Promise.all([0, 1, 2].map((number) => part(id, number)));

        blockIo.join.mockRejectedValueOnce(new Error('down'));
        await expect(service.complete(ADA, id)).rejects.toMatchObject({ status: 503 });
        blockIo.join.mockResolvedValueOnce({ id: 'short', size: 1, createdAt: '' });
        await expect(service.complete(ADA, id)).rejects.toMatchObject({ status: 500 });

        await expect(service.get(ADA, id)).resolves.toMatchObject({ parts: [0, 1, 2] });
        await expect(service.complete(ADA, id)).resolves.toMatchObject({ id });
    });

    it('should take an empty file', async () => {
        blockIo.upload.mockResolvedValue({ id: 'empty', size: 0, createdAt: '' });
        const { id } = await service.create(ADA, { name: 'empty', size: 0 });

        await expect(service.complete(ADA, id)).resolves.toStrictEqual({
            id,
            name: 'empty',
            description: '',
            tagIds: [],
            ready: false,
            path: '',
            metadata: {},
            hasLocation: false,
            size: 0,
            type: '',
            createdAt: expect.any(String),
        });
    });

    it('should not mix two files that only differ in their folder', async () => {
        const one = await service.create(ADA, { ...file, size: 5, path: 'Discos/Uno' });
        const two = await service.create(ADA, { ...file, size: 5, path: 'Discos/Dos' });

        expect(two.id).not.toBe(one.id);
        expect(two).toMatchObject({ path: 'Discos/Dos', originalName: file.name, modifiedAt: file.modifiedAt });
        await expect(service.create(ADA, { ...file, size: 5, path: 'Discos/Uno' })).resolves.toMatchObject({
            id: one.id,
        });
    });

    it('should save what the file says and what the user has decided before starting', async () => {
        const [{ id: tag }] = await database.query<{ id: number }>(
            `insert into tags (owner_id, name, hue) values ($1, 'foto', 'blue') returning id`,
            [ADA],
        );
        const metadata = { camera: 'Canon', takenAt: '2026-08-03T18:20:01' };
        const location = [{ offset: 0, data: 'AAAA' }];
        const prepared = { name: ' Playa ', description: 'Una tarde', tagIds: [tag, tag] };
        const { status, body } = await call('POST', '/uploads', { ...file, metadata, location, prepared });
        expect(status).toBe(201);
        await Promise.all([0, 1, 2].map((number) => part(body.id, number)));

        await expect(service.complete(ADA, body.id)).resolves.toMatchObject({
            name: 'Playa',
            description: 'Una tarde',
            tagIds: [tag],
            ready: true,
            metadata,
            hasLocation: true,
        });
        await expect(call('POST', '/uploads', { ...file, prepared: { tagIds: [9999] } })).resolves.toMatchObject({
            status: 404,
        });
    });

    it('should send again only the parts that change with the location', async () => {
        const location = [{ offset: PART_SIZE - 1, data: 'AAAA' }];
        const { id } = await service.create(ADA, { ...file, location });
        await Promise.all([0, 1, 2].map((number) => part(id, number)));

        await expect(service.create(ADA, { ...file, location })).resolves.toMatchObject({ id, parts: [0, 1, 2] });
        // Now without it
        await expect(service.create(ADA, { ...file, prepared: { tagIds: [], name: 'b' } })).resolves.toMatchObject({
            id,
            name: 'b',
            parts: [2],
        });
        await expect(pending()).resolves.toStrictEqual(['part 0', 'part 1']);
        // And with it again
        await expect(service.create(ADA, { ...file, location })).resolves.toMatchObject({ parts: [2], name: 'b' });
    });

    it('should know which files are already here, although their name is another one now', async () => {
        const { modifiedAt } = file;
        const wanted = (path: string, name = 'a.jpg', size = 5) => ({ path, name, size, modifiedAt });
        blockIo.join.mockResolvedValue({ id: 'whole', size: 5, createdAt: '' });

        for (const path of ['Fotos', 'Fotos/Roma', 'Fotos/Tirada']) {
            const { id } = await service.create(ADA, wanted(path));
            await service.addPart(id, { number: 0, blob: path, sha256: path, size: 5 });
            await service.complete(ADA, id);
        }

        await database.query(`update files set name = 'otro.jpg' where path = 'Fotos/Roma'`);
        await database.query(`update files set trashed_at = now() where path = 'Fotos/Tirada'`);
        await service.create(ADA, wanted('Fotos/A medias'));
        const files = [
            wanted('Fotos/Tirada'),
            wanted('Fotos/Roma'),
            wanted('Fotos/A medias'),
            wanted('Fotos', 'b.jpg'),
            wanted('Fotos', 'a.jpg', 6),
            wanted('Fotos'),
        ];

        await expect(call('POST', '/uploads/known', { files })).resolves.toMatchObject({
            status: 200,
            body: { known: [1, 5] },
        });
        await expect(service.known(BOB, files)).resolves.toStrictEqual([]);
    });

    it('should not keep two blobs of the same part', async () => {
        const { id } = await service.create(ADA, file);

        await expect(part(id, 0)).resolves.toBe(true);
        await expect(part(id, 0, 'again')).resolves.toBe(false);
        await expect(pending()).resolves.toStrictEqual([]);

        // The file changed meanwhile
        await expect(part(id, 0, 'other', 'other hash')).resolves.toBe(true);
        await expect(pending()).resolves.toStrictEqual(['part 0']);
        await expect(service.get(ADA, id)).resolves.toMatchObject({ parts: [0] });
    });

    it('should refuse a part that does not fit', async () => {
        const { id } = await service.create(ADA, file);
        const add = (number: number, size: number) => service.addPart(id, { number, size, blob: 'a', sha256: 'a' });

        await expect(add(0, 5)).rejects.toMatchObject({ status: 400 });
        await expect(add(3, 0)).rejects.toMatchObject({ status: 400 });
        await expect(add(2, 5)).resolves.toBe(true);
    });

    it('should cancel it', async () => {
        const { id } = await service.create(ADA, file);
        await part(id, 0);

        await expect(call('DELETE', `/uploads/${id}`)).resolves.toMatchObject({ status: 204 });
        await expect(pending()).resolves.toStrictEqual(['part 0']);
        await expect(call('GET', `/uploads/${id}`)).resolves.toMatchObject({ status: 404 });
        await expect(part(id, 1)).rejects.toMatchObject({ status: 404 });
    });

    it('should let what is going finish, also without the permission to upload', async () => {
        const { id } = await service.create(ADA, file);
        ({ call } = await serve(new UploadsController(service, getGuard(['uploads:manage']))));

        await expect(call('POST', '/uploads', { ...file, name: 'b' })).resolves.toMatchObject({ status: 403 });
        await expect(call('GET', '/uploads')).resolves.toMatchObject({ body: [{ id }] });
        await expect(call('DELETE', `/uploads/${id}`)).resolves.toMatchObject({ status: 204 });
    });

    it('should not know the uploads of someone else', async () => {
        const { id } = await service.create(BOB, file);

        await expect(call('GET', `/uploads/${id}`)).resolves.toMatchObject({ status: 404 });
        await expect(call('DELETE', `/uploads/${id}`)).resolves.toMatchObject({ status: 404 });
        await expect(call('POST', `/uploads/${id}/complete`)).resolves.toMatchObject({ status: 404 });
        await expect(service.get(BOB, id)).resolves.toBeDefined();
    });

    it.each([
        { name: 'a' },
        { name: '', size: 1 },
        { name: 'a', size: -1 },
        { name: 'a', size: 1.5 },
        { name: 'a', size: 1, modifiedAt: 'yesterday' },
        { name: 'a', size: 1, owner: BOB },
        { name: 'a', size: 1, metadata: { other: 1 } },
        { name: 'a', size: 1, location: [{ offset: 0, data: 'not base64!' }] },
    ])('should refuse %j', async (body) => {
        await expect(call('POST', '/uploads', body)).resolves.toMatchObject({ status: 400 });
    });
});
