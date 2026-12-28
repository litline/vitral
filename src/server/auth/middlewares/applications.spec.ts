import { ADA, addPeople, getDatabase } from '@mocks/database.mock';
import { getLoggerService } from '@mocks/logger-service.mock';
import { serve } from '@mocks/serve.mock';

import { Permission } from '../../../package';
import { readGrant } from '../../../transfer/protocol/grant-token.function';
import { PART_SIZE } from '../../../transfer/protocol/parts.function';

import { ValidateOrigin } from '../../crosscutting/common/middlewares/validate-origin.middleware';
import { FilesController } from '../../files/controllers/files.controller';
import { TrashController } from '../../files/controllers/trash.controller';
import { FileService } from '../../files/services/file.service';
import { TrashService } from '../../files/services/trash.service';
import { FoldersController } from '../../folders/controllers/folders.controller';
import { FolderService } from '../../folders/services/folder.service';
import { QuotaService } from '../../people/services/quota.service';
import { TagsController } from '../../tags/controllers/tags.controller';
import { TagService } from '../../tags/services/tag.service';
import { ConnectionsController } from '../../transfers/controllers/connections.controller';
import { ConnectionService } from '../../transfers/services/connection.service';
import { UploadsController } from '../../uploads/controllers/uploads.controller';
import { UploadService } from '../../uploads/services/upload.service';

import { MeController } from '../controllers/me.controller';
import { QuotaController } from '../controllers/quota.controller';
import { ApplicationService } from '../services/application.service';
import { Guard } from './guard.middleware';

const environment = {
    publicUrl: 'http://localhost:4300',
    allowedOrigins: [],
    transferSecret: 'secret',
    stunUrls: [],
    defaultQuota: 1000,
    storageLimit: 1000,
    ketoApplication: 'vitral',
};
const FILE = 'dddddddd-0000-4000-8000-000000000001';
const ADAS = 'dddddddd-0000-4000-8000-000000000002';

/** Another application, through the real guard and with the real tables */
describe('Applications', () => {
    let database: Awaited<ReturnType<typeof getDatabase>>;
    let call: Awaited<ReturnType<typeof serve>>['call'];
    let owner: string;
    let connections: ConnectionService;
    const permissions = vi.fn<(id: string) => Promise<ReadonlySet<Permission>>>();
    const onOffer = vi.fn();
    const from = (headers: Record<string, string> = {}, token = 'surco') => ({
        authorization: `Bearer ${token}`,
        ...headers,
    });
    const ask = (method: string, path: string, body?: unknown, headers?: Record<string, string>) =>
        call(method, path, body, from(headers));

    beforeAll(async () => {
        database = await getDatabase();
        await addPeople(database);
    });
    afterAll(() => database.close());
    beforeEach(async () => {
        await database.query('truncate files, uploads, folders, tags cascade');
        permissions.mockImplementation(async (id) =>
            id === 'ServiceAccount:surco' || id === ADA ? new Set<Permission>(['use', 'uploads:manage']) : new Set(),
        );

        const applications = new ApplicationService(database, {} as never, environment, getLoggerService());
        // The tokens have their own tests
        vi.spyOn(applications, 'identify').mockImplementation(async (token) => token || undefined);
        const guard = new Guard(
            { get: async (token) => (token ? { id: 'session', user: { id: ADA, name: 'Ada' } } : undefined) },
            applications,
            { permissions },
            environment,
        );
        const folders = new FolderService(database);
        connections = new ConnectionService(environment);
        const trash = new TrashService(database, { add: vi.fn(), run: vi.fn() } as never, getLoggerService());
        const quota = new QuotaService(database, { profiles: async () => [] }, environment);

        connections.attach(({ id, user }) => {
            onOffer(user);
            connections.answer(id, 'answer');
        });
        ({ call } = await serve({
            path: '',
            middlewares: { before: [new ValidateOrigin(environment)] },
            routes: [],
            subControllers: [
                new FilesController(new FileService(database, folders, environment), trash, {} as never, guard),
                new TrashController(trash, guard),
                new FoldersController(folders, guard),
                new TagsController(new TagService(database), guard),
                new ConnectionsController(connections, environment, guard),
                new UploadsController(
                    new UploadService(database, quota, {} as never, { add: vi.fn() } as never, environment),
                    guard,
                ),
                new MeController(guard, {} as never, {} as never, {} as never, {} as never, {}),
                new QuotaController(guard, quota),
            ],
        }));
        owner = (await applications.owner('surco')).id;

        for (const [id, user] of [
            [FILE, owner],
            [ADAS, ADA],
        ]) {
            await database.query(
                `insert into files (id, owner_id, name, original_name, size, blob_id) values ($1, $2, 'a', 'a', 20, 'b')`,
                [id, user],
            );
        }
    });

    it('should keep its own files, and never reach the ones of a person', async () => {
        await expect(ask('GET', '/files')).resolves.toMatchObject({ status: 200, body: { data: [{ id: FILE }] } });
        await expect(ask('POST', `/files/${ADAS}/download`)).resolves.toMatchObject({ status: 404 });
        await expect(ask('PATCH', '/files', { ids: [ADAS], name: 'b' })).resolves.toMatchObject({ status: 404 });
        await expect(ask('POST', '/trash', { ids: [ADAS] })).resolves.toMatchObject({ status: 404 });

        const tag = await ask('POST', '/tags', { name: 'album:A' });
        const rule = { all: [{ any: [{ tag: tag.body.id }] }], none: [] };
        await expect(ask('PATCH', '/files', { ids: [FILE], addTags: [tag.body.id] })).resolves.toMatchObject({
            status: 204,
        });
        await expect(ask('POST', '/folders', { name: 'A', parentId: null, rule })).resolves.toMatchObject({
            status: 201,
            body: { files: 1 },
        });
        const adas = await call('GET', '/tags', undefined, { cookie: 'vitral_session=1' });
        expect(adas.body).toStrictEqual([]);
    });

    it('should know how much space it has left, and that everybody shares the disk', async () => {
        const quota = () => ask('GET', '/quota').then(({ body }) => body);

        await expect(quota()).resolves.toStrictEqual({ limit: 1000, used: 20, free: 960, maxFile: null });
        // What is on its way also takes space
        await ask('POST', '/uploads', { name: 'b', size: 80 });
        await expect(quota()).resolves.toStrictEqual({ limit: 1000, used: 100, free: 880, maxFile: null });
        await database.query('update files set size = 5000 where id = $1', [ADAS]);
        await expect(quota()).resolves.toMatchObject({ used: 100, free: 0 });

        await expect(call('GET', '/quota')).resolves.toMatchObject({ status: 401 });
        await expect(call('GET', '/quota', undefined, from({}, 'other'))).resolves.toMatchObject({ status: 403 });
        await expect(call('GET', '/quota', undefined, { cookie: 'vitral_session=1' })).resolves.toMatchObject({
            status: 200,
            body: { used: 5000 },
        });
    });

    it('should not do what is only for people, whatever Keto says', async () => {
        permissions.mockResolvedValue(new Set<Permission>(['use', 'configure', 'uploads:manage']));
        await ask('POST', '/trash', { ids: [FILE] });

        for (const [method, path, body] of [
            ['DELETE', '/trash'],
            ['DELETE', `/files/${FILE}`],
            ['DELETE', `/files/${FILE}/location`],
            ['GET', '/me'],
        ] as const) {
            await expect(ask(method, path, body)).resolves.toMatchObject({ status: 403 });
        }

        await expect(ask('POST', '/trash/restore', { ids: [FILE] })).resolves.toMatchObject({ status: 204 });
    });

    it('should give each person a permission that is only of use in its own connections', async () => {
        const grant = async (person?: string, path = '') => {
            const headers = person ? { 'on-behalf-of': person } : undefined;
            const { body } = await ask('POST', `/files/${FILE}/download${path}`, undefined, headers);

            return { ...readGrant(body.token, 'secret')!, body };
        };
        const ana = await grant('ana', '?partSize=65536');

        expect(ana).toMatchObject({ user: 'app:surco:ana', partSize: 65_536, body: { partSize: 65_536 } });
        // Five minutes
        expect(ana.exp - Date.now() / 1000).toBeGreaterThan(290);
        expect(ana.exp - Date.now() / 1000).toBeLessThanOrEqual(300);
        await expect(grant('luis')).resolves.toMatchObject({ user: 'app:surco:luis', partSize: PART_SIZE });
        await expect(grant()).resolves.toMatchObject({ user: 'app:surco:' });

        await expect(ask('POST', '/connections', { sdp: 'offer' }, { 'on-behalf-of': 'ana' })).resolves.toMatchObject({
            body: { sdp: 'answer' },
        });
        expect(onOffer).toHaveBeenLastCalledWith('app:surco:ana');

        // Also through QUIC, for the app that Surco has
        connections.announce({ id: 'a'.repeat(64), addresses: [], relays: [] });
        const endpoint = 'e'.repeat(64);
        const node = await ask('POST', '/connections/node', { endpoint }, { 'on-behalf-of': 'ana' });
        expect(readGrant(node.body.ticket, 'secret')).toMatchObject({ kind: 'connect', user: 'app:surco:ana', endpoint });

        const upload = await ask('POST', '/uploads', { name: 'b', size: 5 }, { 'on-behalf-of': 'ana' });
        expect(readGrant(upload.body.token, 'secret')).toMatchObject({ kind: 'upload', user: 'app:surco:ana' });
        const same = await ask('GET', `/uploads/${upload.body.id}`, undefined, { 'on-behalf-of': 'luis' });
        expect(readGrant(same.body.token, 'secret')).toMatchObject({ user: 'app:surco:luis' });
    });

    it.each(['', 'a:b', 'ana@example.com', 'a'.repeat(65), 'a, b'])('should refuse to act for "%s"', async (person) => {
        const { status } = await ask('GET', '/files', undefined, { 'on-behalf-of': person });

        expect(status).toBe(400);
    });

    it.each(['0', '16383', '16777217', '1e5', '-65536', '99999999', '65536.5'])(
        'should refuse parts of %s bytes',
        async (size) => {
            const { status } = await ask('POST', `/files/${FILE}/download?partSize=${size}`);

            expect(status).toBe(400);
        },
    );

    it('should need a good token and the permission, and leave no trace of who has none', async () => {
        const list = (headers: Record<string, string>) => call('GET', '/files', undefined, headers);

        await expect(list(from({}, 'other'))).resolves.toMatchObject({ status: 403 });
        await expect(list({ authorization: 'Bearer' })).resolves.toMatchObject({ status: 401 });
        await expect(database.query('select client_id as id from applications')).resolves.toStrictEqual([
            { id: 'surco' },
        ]);
    });

    it('should not mix the two doors', async () => {
        const cookie = 'vitral_session=1';

        // The cookie does not help a wrong token, and the token does not take away the protection of the cookie
        await expect(call('GET', '/files', undefined, { authorization: 'Bearer ', cookie })).resolves.toMatchObject({
            status: 401,
        });
        await expect(ask('POST', '/trash', { ids: [FILE] }, { cookie })).resolves.toMatchObject({ status: 403 });
        await expect(call('POST', '/trash', { ids: [ADAS] }, { cookie })).resolves.toMatchObject({ status: 403 });
        // A person can not say that it is somebody else
        const { body } = await call('POST', `/files/${ADAS}/download`, undefined, {
            cookie,
            origin: environment.publicUrl,
            'on-behalf-of': 'ana',
        });
        expect(readGrant(body.token, 'secret')).toMatchObject({ user: ADA });
    });
});
