import { createHash } from 'node:crypto';

import { getDatabase } from '@mocks/database.mock';
import { getGuard, serve } from '@mocks/serve.mock';

import { BlobDeletionService } from '../storage/services/blob-deletion.service';

import { InstallersController } from './controllers/installers.controller';
import { InstallerService } from './services/installer.service';

const MB = 1024 * 1024;
const DEB = 'Vitral_1.4.0_amd64.deb';

describe('Installers', () => {
    let database: Awaited<ReturnType<typeof getDatabase>>;
    let blobs: Map<string, Uint8Array>;
    let service: InstallerService;
    const join = vi.fn();

    const start = (closed: Parameters<typeof getGuard>[0] = []) =>
        serve(new InstallersController(service, getGuard(closed)));
    const put = async (url: string, name: string, body: Uint8Array<ArrayBuffer>) => {
        const response = await fetch(`${url}/installers/${name}`, { method: 'PUT', body });

        return { status: response.status, body: await response.json() };
    };
    const pending = async () =>
        (await database.query<{ id: string }>('select blob_id as id from blob_deletions')).map(({ id }) => id).sort();

    beforeAll(async () => {
        database = await getDatabase();
    });
    afterAll(() => database.close());
    beforeEach(async () => {
        await database.query('truncate installers, blob_deletions');
        blobs = new Map();
        const save = (data: Uint8Array, kind: string) => {
            const id = `${kind}-${blobs.size}`;
            blobs.set(id, data);

            return { id, size: data.length, createdAt: '' };
        };
        join.mockImplementation(async (parts: string[]) =>
            save(Buffer.concat(parts.map((id) => blobs.get(id)!)), 'whole'),
        );
        service = new InstallerService(
            database,
            {
                upload: async (data) => save(data, 'part'),
                join,
                read: async (id, offset, length) =>
                    new Uint8Array(blobs.get(id)!.subarray(offset, offset + length)),
            },
            new BlobDeletionService(database, { delete: async () => {} }, {} as never),
        );
    });

    it('should publish in pieces, and give it to anybody as it was', async () => {
        const content = new Uint8Array(9 * MB).map((_, index) => index % 251);
        const { url, call } = await start(['session', 'use', 'configure']);
        const sha256 = createHash('sha256').update(content).digest('hex');

        const published = await put(url, DEB, content);
        const expected = {
            name: DEB,
            system: 'linux',
            format: 'deb',
            version: '1.4.0',
            size: 9 * MB,
            sha256,
            publishedAt: expect.any(String),
            url: `/api/installers/${DEB}`,
        };
        expect(published).toStrictEqual({ status: 200, body: expected });
        await expect(call('GET', '/installers')).resolves.toMatchObject({ status: 200, body: [expected] });
        expect(join.mock.lastCall![0].length).toBeGreaterThan(1);
        await expect(pending()).resolves.toStrictEqual([...join.mock.lastCall![0]].sort());

        const response = await fetch(`${url}/installers/${DEB}`);
        expect(Object.fromEntries(response.headers)).toMatchObject({
            'content-type': 'application/octet-stream',
            'content-length': String(9 * MB),
            'content-disposition': `attachment; filename="${DEB}"`,
            'cache-control': 'public, max-age=3600',
        });
        expect(createHash('sha256').update(Buffer.from(await response.arrayBuffer())).digest('hex')).toBe(sha256);
    });

    it('should keep only the last one of each format', async () => {
        const { url, call } = await start();
        await put(url, DEB, new Uint8Array(1));
        await put(url, 'Vitral_1.4.0_arm64.apk', new Uint8Array(1));
        const [{ blob }] = await database.query<{ blob: string }>(
            `select blob_id as blob from installers where format = 'deb'`,
        );
        await put(url, 'Vitral_1.5.0_amd64.deb', new Uint8Array(2));

        const { body } = await call('GET', '/installers');
        expect(body.map(({ name }: { name: string }) => name).sort()).toStrictEqual([
            'Vitral_1.4.0_arm64.apk',
            'Vitral_1.5.0_amd64.deb',
        ]);
        await expect(pending()).resolves.toContain(blob);
        await expect(call('GET', `/installers/${DEB}`)).resolves.toMatchObject({ status: 404 });
        const apk = await fetch(`${url}/installers/Vitral_1.4.0_arm64.apk`);
        expect(apk.headers.get('content-type')).toBe('application/vnd.android.package-archive');
        await apk.arrayBuffer();
    });

    it('should only take installers, from who can publish, and that are not empty', async () => {
        const { url } = await start();
        await expect(put(url, 'other_1.0.0_amd64.deb', new Uint8Array(1))).resolves.toMatchObject({ status: 404 });
        await expect(put(url, DEB, new Uint8Array(0))).resolves.toMatchObject({ status: 400 });

        const closed = await start(['publish']);
        await expect(put(closed.url, DEB, new Uint8Array(1))).resolves.toMatchObject({ status: 403 });
        await expect(service.list()).resolves.toStrictEqual([]);
        expect(blobs.size).toBe(0);
    });

    it('should stop one that is too big, and leave nothing behind when it breaks', async () => {
        const piece = new Uint8Array(100 * MB);
        const endless = async function* () {
            for (;;) {
                yield piece;
            }
        };
        await expect(service.publish(DEB, endless())).rejects.toMatchObject({ status: 413 });

        join.mockRejectedValue(new Error('down'));
        const { url } = await start();
        await expect(put(url, DEB, new Uint8Array(1))).resolves.toMatchObject({ status: 500 });
        await expect(pending()).resolves.toStrictEqual([...blobs.keys()].sort());
        await expect(service.list()).resolves.toStrictEqual([]);
    });
});
