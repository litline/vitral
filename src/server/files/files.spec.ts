import { ADA, addPeople, BOB, getDatabase } from '@mocks/database.mock';
import { getGuard, serve } from '@mocks/serve.mock';

import { FilePage } from '../../package';
import { readGrant } from '../../transfer/protocol/grant-token.function';

import { FilesController } from './controllers/files.controller';
import { FileService } from './services/file.service';

const id = (number: number) => `dddddddd-0000-4000-8000-00000000000${number}`;

describe('Files', () => {
    let database: Awaited<ReturnType<typeof getDatabase>>;
    let call: Awaited<ReturnType<typeof serve>>['call'];
    const deletions = { add: vi.fn(), run: vi.fn() };

    const add = (number: number, owner = ADA, created = '2026-12-25 10:00:00.123456+00') =>
        database.query(
            `insert into files (id, owner_id, name, size, media_type, blob_id, created_at)
             values ($1, $2, $3, 20, 'text/plain', $4, $5)`,
            [id(number), owner, `file ${number}`, `blob ${number}`, created],
        );

    beforeAll(async () => {
        database = await getDatabase();
        await addPeople(database);
    });
    afterAll(() => database.close());
    beforeEach(async () => {
        await database.query('truncate files');
        ({ call } = await serve(
            new FilesController(new FileService(database, deletions, { transferSecret: 'secret' }), getGuard()),
        ));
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
        });

        const second = (await call('GET', `/files?limit=2&after=${first.next}`)).body as FilePage;
        expect(second.data.map((file) => file.id)).toStrictEqual([id(1)]);
        expect(second.next).toBeUndefined();
    });

    it.each(['limit=0', 'limit=201', 'limit=a', 'other=1', 'after=nothing'])('should refuse %s', async (query) => {
        await expect(call('GET', `/files?${query}`)).resolves.toMatchObject({ status: 400 });
    });

    it('should delete the row and note its blob', async () => {
        await add(1);

        await expect(call('DELETE', `/files/${id(1)}`)).resolves.toMatchObject({ status: 204 });
        expect(deletions.add).toHaveBeenCalledExactlyOnceWith(expect.anything(), ['blob 1']);
        await expect(call('DELETE', `/files/${id(1)}`)).resolves.toMatchObject({ status: 404 });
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

        await expect(call('DELETE', `/files/${id(4)}`)).resolves.toMatchObject({ status: 404 });
        await expect(call('POST', `/files/${id(4)}/download`)).resolves.toMatchObject({ status: 404 });
        await expect(call('DELETE', '/files/nothing')).resolves.toMatchObject({ status: 400 });
        await expect(database.query('select id from files')).resolves.toHaveLength(1);
        expect(deletions.add).not.toHaveBeenCalled();
    });

    it('should need permission', async () => {
        const closed = await serve(new FilesController({} as never, getGuard(['use'])));

        await expect(closed.call('GET', '/files')).resolves.toMatchObject({ status: 403 });
    });
});
