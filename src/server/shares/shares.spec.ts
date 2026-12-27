import { ADA, addPeople, BOB, getDatabase } from '@mocks/database.mock';
import { getLoggerService } from '@mocks/logger-service.mock';
import { getGuard, serve } from '@mocks/serve.mock';

import {
    Claim,
    ClaimReceipt,
    ClaimStatus,
    Permission,
    Share,
    ShareChanges,
    ShareCheck,
    Shared,
    SharedDownload,
    SharedDownloads,
    ShareFile,
} from '../../package';
import { readGrant } from '../../transfer/protocol/grant-token.function';

import { FolderService } from '../folders/services/folder.service';
import { PeopleService } from '../people/services/people.service';
import { TagService } from '../tags/services/tag.service';

import { ClaimsController } from './controllers/claims.controller';
import { SharedController } from './controllers/shared.controller';
import { SharesController } from './controllers/shares.controller';
import { SharingAdminController } from './controllers/sharing-admin.controller';
import { ClaimService } from './services/claim.service';
import { LinkService } from './services/link.service';
import { ShareService } from './services/share.service';
import { SharedService } from './services/shared.service';

const id = (number: number) => `dddddddd-0000-4000-8000-${`${number}`.padStart(12, '0')}`;
const environment = { publicUrl: 'https://vitral.test', transferSecret: 'secret', stunUrls: ['stun:example.com'] };
const DAY = 24 * 60 * 60_000;
const inDays = (days: number) => new Date(Date.now() + days * DAY).toISOString();

describe('Sharing', () => {
    let database: Awaited<ReturnType<typeof getDatabase>>;
    let call: Awaited<ReturnType<typeof serve>>['call'];
    let claims: ClaimService;
    let folder: string;
    const tags = { music: 0, live: 0 };
    const permissions = vi.fn();
    const limitsOf = vi.fn();
    const note = vi.fn();
    const connect = vi.fn();
    /** What Ada can not do */
    let closed: Permission[];
    const logger = getLoggerService();

    const add = (number: number, tagIds: number[] = [tags.music], more: { owner?: string; ready?: boolean } = {}) =>
        database.query(
            `insert into files (id, owner_id, name, original_name, size, media_type, blob_id, tag_ids, ready)
             values ($1, $2, $3, $3, 20, 'audio/mpeg', $4, $5, $6)`,
            [id(number), more.owner ?? ADA, `${number}.mp3`, `blob ${number}`, tagIds, more.ready ?? true],
        );
    const share = async (more: object = {}) => {
        const { status, body } = await call('POST', '/shares', {
            title: 'Ariete',
            password: null,
            expiresAt: null,
            ...('fileIds' in more ? {} : { folderId: folder }),
            ...more,
        });
        expect(status).toBe(201);

        return body as Share;
    };
    const secretOf = ({ url }: { url?: string }) => new URL(url!).hash.slice(1);
    const open = (link: Share, password?: string) =>
        call('POST', `/shared/${link.id}/open`, { secret: secretOf(link), password });
    const opened = async (link: Share, password?: string) => (await open(link, password)).body as Shared;
    const names = async (link: Share) => (await opened(link)).files?.map(({ name }) => name).sort();
    const claim = (link: Share, more: object = {}) =>
        call('POST', `/shared/${link.id}/claims`, {
            secret: secretOf(link),
            reason: 'copyright',
            name: 'Eve',
            email: 'eve@example.com',
            work: 'Song',
            text: 'It is mine',
            truthful: true,
            ...more,
        });
    const listed = async () => (await call('GET', '/admin/claims')).body as Claim[];

    beforeAll(async () => {
        database = await getDatabase();
    });
    afterAll(() => database.close());
    beforeEach(async () => {
        closed = [];
        note.mockReset();
        await database.query('truncate users cascade');
        await addPeople(database);
        const tagService = new TagService(database);
        const folders = new FolderService(database);
        tags.music = (await tagService.create(ADA, { name: 'music', hue: 'blue' })).id;
        tags.live = (await tagService.create(ADA, { name: 'live', hue: 'blue' })).id;
        const rule = (tag: number) => ({ all: [{ any: [{ tag }] }], none: [] });
        folder = (await folders.create(ADA, { name: 'Ariete', parentId: null, rule: rule(tags.music) })).id;
        await folders.create(ADA, { name: 'Live', parentId: folder, rule: rule(tags.live) });
        await add(1);
        await add(2, [tags.music, tags.live]);

        permissions.mockResolvedValue(new Set(['use', 'sharing:manage']));
        limitsOf.mockResolvedValue({ quota: 100, maxFile: null, maxLinks: null });
        connect.mockResolvedValue('answer');
        const shares = new ShareService(database, { limitsOf }, environment);
        claims = new ClaimService(database, environment);
        ({ call } = await serve({
            path: '',
            routes: [],
            subControllers: [
                new SharesController(shares, getGuard(closed), logger),
                new SharedController(new SharedService(database, { permissions }, { connect }, environment), claims),
                new ClaimsController(claims),
                new SharingAdminController(
                    claims,
                    new LinkService(database, { permissions }),
                    { note },
                    getGuard(closed),
                ),
            ],
        }));
    });

    describe('what is in a link', () => {
        it('should be what the folder had, and never what arrives later', async () => {
            await add(3, [tags.music], { ready: false });
            const link = await share({ note: ' for Bob ', expiresAt: inDays(30) });
            await add(4);

            expect(link).toStrictEqual({
                id: expect.any(String),
                title: 'Ariete',
                note: 'for Bob',
                url: expect.stringMatching(new RegExp(`^https://vitral.test/s/${link.id}#[\\w-]{32}$`)),
                createdAt: expect.any(String),
                expiresAt: expect.any(String),
                expired: false,
                hasPassword: false,
                files: 2,
                size: 40,
                opened: 0,
            });
            const { files, title, stunUrls } = await opened(link);
            expect({ title, stunUrls }).toStrictEqual({ title: 'Ariete', stunUrls: environment.stunUrls });
            expect(files.sort((a, b) => a.name.localeCompare(b.name))).toStrictEqual([
                { id: id(1), name: '1.mp3', size: 20, type: 'audio/mpeg', path: [] },
                { id: id(2), name: '2.mp3', size: 20, type: 'audio/mpeg', path: ['Live'] },
            ]);
        });

        it('should follow the names and the trash, but not the tags nor the folder', async () => {
            const link = await share();

            await database.query(`update files set name = 'new.mp3', tag_ids = '{}' where id = $1`, [id(1)]);
            await database.query('update files set trashed_at = now() where id = $1', [id(2)]);
            await database.query('delete from folders');
            await expect(names(link)).resolves.toStrictEqual(['new.mp3']);

            await database.query('update files set trashed_at = null where id = $1', [id(2)]);
            await expect(names(link)).resolves.toStrictEqual(['2.mp3', 'new.mp3']);

            // With nothing in it, it is as if it was not there
            await database.query('delete from files');
            await expect(open(link)).resolves.toMatchObject({ status: 404 });
        });

        it('should be some files, and only of the user', async () => {
            await add(5, [], { owner: BOB });
            await expect(names(await share({ fileIds: [id(2)] }))).resolves.toStrictEqual(['2.mp3']);

            const create = (target: object) =>
                call('POST', '/shares', { title: 'a', password: null, expiresAt: null, ...target });
            await expect(create({ fileIds: [id(1), id(5)] })).resolves.toMatchObject({ status: 404 });
            await expect(create({ folderId: id(9) })).resolves.toMatchObject({ status: 404 });
            await expect(create({})).resolves.toMatchObject({ status: 400 });
            await expect(create({ folderId: folder, fileIds: [id(1)] })).resolves.toMatchObject({ status: 400 });
            await expect(create({ fileIds: [id(1)], expiresAt: inDays(-1) })).resolves.toMatchObject({ status: 400 });
            await expect(create({ fileIds: [id(1)], expiresAt: 'soon' })).resolves.toMatchObject({ status: 400 });

            await database.query('update files set trashed_at = now()');
            await expect(create({ folderId: folder })).resolves.toMatchObject({
                status: 409,
                body: { code: 'NOTHING_TO_SHARE' },
            });
        });

        it('should be said before creating it', async () => {
            await database.query(`update files set location = '[]' where id = $1`, [id(2)]);
            const { body } = await call('POST', '/shares/check', { folderId: folder });

            expect(body as ShareCheck).toStrictEqual({ files: 2, size: 40, located: [id(2)], blocked: 0 });
        });

        it('should let its owner take files out', async () => {
            const link = await share();
            const files = async () => (await call('GET', `/shares/${link.id}/files`)).body as ShareFile[];
            const remove = (number: number) => call('PATCH', `/shares/${link.id}/files`, { remove: [id(number)] });
            await expect(files()).resolves.toHaveLength(2);

            await expect(remove(1)).resolves.toMatchObject({ status: 204 });
            await expect(remove(1)).resolves.toMatchObject({ status: 404 });
            await expect(files()).resolves.toMatchObject([{ id: id(2) }]);
            await expect(names(link)).resolves.toStrictEqual(['2.mp3']);
        });
    });

    describe('what changes in its folder', () => {
        const changes = async ({ id: link }: Share) =>
            (await call('GET', `/shares/${link}/changes`)).body as ShareChanges;
        const update = ({ id: link }: Share, body: object) => call('PATCH', `/shares/${link}/files`, body);
        const counted = async () => ((await call('GET', '/shares')).body as Share[])[0].changes;
        const retag = (number: number, tagIds: number[]) =>
            database.query('update files set tag_ids = $2 where id = $1', [id(number), tagIds]);

        it('should offer the new ones, and add only the ones its owner wants', async () => {
            const link = await share();
            await expect(counted()).resolves.toBeUndefined();

            await add(3, [tags.music, tags.live]);
            await add(4);
            await add(5, [tags.music], { ready: false });
            await add(6, [tags.live]);
            await database.query(`update files set location = '[]' where id = $1`, [id(4)]);
            await expect(counted()).resolves.toStrictEqual({ arrived: 2, left: 0 });
            const { arrived, left, located } = await changes(link);
            expect(arrived.sort((a, b) => a.name.localeCompare(b.name))).toStrictEqual([
                { id: id(3), name: '3.mp3', size: 20, type: 'audio/mpeg', path: ['Live'] },
                { id: id(4), name: '4.mp3', size: 20, type: 'audio/mpeg', path: [] },
            ]);
            expect({ left, located }).toStrictEqual({ left: [], located: [id(4)] });

            await expect(update(link, { add: [id(3)], remove: [id(4)] })).resolves.toMatchObject({ status: 204 });
            await expect(names(link)).resolves.toStrictEqual(['1.mp3', '2.mp3', '3.mp3']);
            // What was not wanted is not offered again
            await expect(counted()).resolves.toBeUndefined();
            await expect(update(link, { add: [id(4)] })).resolves.toMatchObject({ status: 404 });
        });

        it('should never add what is not in the folder', async () => {
            await add(6, [tags.live]);
            await add(7, [tags.music], { owner: BOB });
            const link = await share();

            for (const number of [6, 7, 9]) {
                await expect(update(link, { add: [id(number)] })).resolves.toMatchObject({ status: 404 });
            }

            await expect(update(link, {})).resolves.toMatchObject({ status: 400 });
            await expect(names(link)).resolves.toStrictEqual(['1.mp3', '2.mp3']);
        });

        it('should tell which ones left it, until its owner decides', async () => {
            const link = await share();
            await retag(1, []);
            await retag(2, []);
            await expect(counted()).resolves.toStrictEqual({ arrived: 0, left: 2 });
            await expect(names(link)).resolves.toStrictEqual(['1.mp3', '2.mp3']);
            await expect(changes(link)).resolves.toMatchObject({ left: [{ name: '1.mp3' }, { name: '2.mp3' }] });

            await expect(update(link, { remove: [id(1)], keep: [id(2)] })).resolves.toMatchObject({ status: 204 });
            await expect(names(link)).resolves.toStrictEqual(['2.mp3']);
            await expect(counted()).resolves.toBeUndefined();
            // It was taken out: coming back to the folder does not offer it
            await retag(1, [tags.music]);
            await expect(counted()).resolves.toBeUndefined();
        });

        it('should say nothing without the folder, nor of what does not open', async () => {
            const link = await share({ expiresAt: inDays(1) });
            const some = await share({ fileIds: [id(1)] });
            await add(3);
            await expect(changes(some)).resolves.toStrictEqual({ arrived: [], left: [], located: [] });
            await database.query('delete from shares where id = $1', [some.id]);

            await database.query(`update shares set expires_at = now() - interval '1 second'`);
            await expect(counted()).resolves.toBeUndefined();
            await database.query('update shares set expires_at = null');
            await expect(counted()).resolves.toStrictEqual({ arrived: 1, left: 0 });
            await database.query('delete from folders');
            await expect(counted()).resolves.toBeUndefined();
            await expect(update(link, { add: [id(3)] })).resolves.toMatchObject({ status: 404 });
        });

        it('should add nothing to a link that was closed, nor offer what is claimed', async () => {
            const link = await share();
            await add(3);
            await database.query(`update shares set closed_at = now(), closed_by = 'admin'`);
            await expect(update(link, { add: [id(3)] })).resolves.toMatchObject({
                status: 409,
                body: { code: 'SHARE_CLOSED' },
            });

            await database.query('update shares set closed_at = null, closed_by = null');
            await database.query(
                `insert into claims (id, share_id, reason, text, blocking) values ($1, $2, 'other', '', true)`,
                [id(1), link.id],
            );
            await database.query('insert into claim_files (claim_id, file_id, name) values ($1, $2, $3)', [
                id(1),
                id(3),
                '3.mp3',
            ]);
            await expect(counted()).resolves.toBeUndefined();
        });
    });

    describe('the list', () => {
        it('should have the ones of the user, and say in which ones a file is', async () => {
            const both = await share();
            const second = await share({ fileIds: [id(2)] });
            const list = async (query = '') =>
                ((await call('GET', `/shares${query}`)).body as Share[]).map((one) => one.id);

            await expect(list()).resolves.toStrictEqual([second.id, both.id]);
            await expect(list(`?file=${id(1)}`)).resolves.toStrictEqual([both.id]);
            await expect(call('GET', '/shares?file=a')).resolves.toMatchObject({ status: 400 });

            await database.query('update shares set owner_id = $1 where id = $2', [BOB, both.id]);
            await expect(list()).resolves.toStrictEqual([second.id]);
            await expect(call('DELETE', `/shares/${both.id}`)).resolves.toMatchObject({ status: 404 });
            await expect(call('PATCH', `/shares/${both.id}`, { note: '' })).resolves.toMatchObject({ status: 404 });
            await expect(call('GET', `/shares/${both.id}/files`)).resolves.toMatchObject({ status: 404 });
        });

        it('should keep the links that expired, which can open again', async () => {
            const link = await share({ expiresAt: inDays(1) });
            await database.query(`update shares set expires_at = now() - interval '1 second'`);

            await expect(open(link)).resolves.toMatchObject({ status: 404 });
            await expect(call('GET', '/shares')).resolves.toMatchObject({ body: [{ expired: true }] });

            await call('PATCH', `/shares/${link.id}`, { expiresAt: null, title: 'New' });
            await expect(open(link)).resolves.toMatchObject({ status: 200, body: { title: 'New' } });
        });
    });

    describe('opening', () => {
        it('should count the visits, and not the same one twice', async () => {
            const link = await share({ password: 'open sesame' });
            const count = async () => ((await call('GET', '/shares')).body as Share[])[0];
            await open(link, 'wrong');
            await expect(count()).resolves.toMatchObject({ opened: 0 });

            const { pass } = await opened(link, 'open sesame');
            await call('POST', `/shared/${link.id}/open`, { secret: secretOf(link), password: 'open sesame', pass });
            await expect(count()).resolves.toMatchObject({ opened: 1, openedAt: expect.any(String) });

            await open(link, 'open sesame');
            await call('POST', `/shared/${link.id}/open`, {
                secret: secretOf(link),
                password: 'open sesame',
                pass: 'a',
            });
            await expect(count()).resolves.toMatchObject({ opened: 3 });
        });


        it('should not say why it does not open', async () => {
            const link = await share();
            const secret = secretOf(link);

            const wrong = await call('POST', `/shared/${link.id}/open`, { secret: 'other' });
            const unknown = await call('POST', `/shared/${id(9)}/open`, { secret });
            expect(wrong).toMatchObject({ status: 404 });
            expect(wrong.body).toStrictEqual(unknown.body);

            await call('DELETE', `/shares/${link.id}`);
            const closed = await open(link);
            expect(closed.body).toStrictEqual(unknown.body);
            await expect(call('GET', '/shares')).resolves.toMatchObject({ body: [] });
        });

        it('should close when its owner can not use Vitral', async () => {
            const link = await share();
            permissions.mockResolvedValue(new Set(['use']));

            await expect(open(link)).resolves.toMatchObject({ status: 404 });
            expect(permissions).toHaveBeenCalledWith(ADA);
        });

        it('should ask for the password, and wait after many wrong ones', async () => {
            const link = await share({ password: 'open sesame' });
            expect(link.hasPassword).toBe(true);
            await expect(open(link)).resolves.toMatchObject({ status: 403, body: { code: 'PASSWORD_NEEDED' } });
            await expect(open(link, 'open sesame')).resolves.toMatchObject({ status: 200 });

            for (let attempt = 0; attempt < 10; attempt++) {
                await expect(open(link, 'other')).resolves.toMatchObject({ body: { code: 'PASSWORD_WRONG' } });
            }

            await expect(open(link, 'open sesame')).resolves.toMatchObject({
                status: 429,
                body: { code: 'TOO_MANY_ATTEMPTS' },
            });

            await database.query(`update shares set attempts_since = now() - interval '16 minutes'`);
            await expect(open(link, 'open sesame')).resolves.toMatchObject({ status: 200 });
            // Checking a password is slow on purpose, and here there are many
        }, 20_000);
    });

    describe('downloading', () => {
        const download = async (link: Share, number: number, pass: string) =>
            call('POST', `/shared/${link.id}/files/${id(number)}/download`, { pass });

        it('should give a permission that lasts minutes, only for what is in the link', async () => {
            await add(3);
            const link = await share({ fileIds: [id(1)] });
            const { pass } = await opened(link);
            const { status, body } = await download(link, 1, pass);
            const { token, partSize } = body as SharedDownload;
            const grant = readGrant(token, 'secret')!;

            expect(status).toBe(200);
            expect(grant).toStrictEqual({
                kind: 'download',
                user: `link:${link.id}`,
                blob: 'blob 1',
                size: 20,
                partSize,
                exp: expect.any(Number),
            });
            expect(grant.exp - Date.now() / 1000).toBeLessThanOrEqual(300);
            await expect(download(link, 3, pass)).resolves.toMatchObject({ status: 404 });
            await expect(download(link, 1, `${pass}a`)).resolves.toMatchObject({ status: 404 });
            // A permission to move files is not a pass, nor the pass of another link
            await expect(download(link, 1, token)).resolves.toMatchObject({ status: 404 });
            await expect(download(await share(), 1, pass)).resolves.toMatchObject({ status: 404 });
        });

        it('should give many at once, or none', async () => {
            await add(3);
            const link = await share({ fileIds: [id(1), id(2)] });
            const { pass } = await opened(link);
            const downloads = (...numbers: number[]) =>
                call('POST', `/shared/${link.id}/downloads`, { pass, fileIds: numbers.map(id) });
            const { status, body } = await downloads(2, 1);

            expect(status).toBe(200);
            const grants = (body as SharedDownloads).tokens.map((token) => readGrant(token, 'secret'));
            expect(grants).toMatchObject([{ blob: 'blob 2' }, { blob: 'blob 1' }]);
            await expect(downloads(1, 3)).resolves.toMatchObject({ status: 404 });
            await expect(downloads()).resolves.toMatchObject({ status: 400 });
        });

        it('should never outlive the link', async () => {
            const link = await share({ expiresAt: new Date(Date.now() + 60_000).toISOString() });
            const { body } = await download(link, 1, (await opened(link)).pass);

            expect(Date.parse((body as SharedDownload).expiresAt)).toBeLessThan(Date.now() + 62_000);
        });

        it('should connect who has opened it, as the link', async () => {
            const link = await share({ password: 'open sesame' });
            const { pass } = await opened(link, 'open sesame');
            const offer = () => call('POST', `/shared/${link.id}/connections`, { pass, sdp: 'offer' });

            await expect(offer()).resolves.toMatchObject({ status: 200, body: { sdp: 'answer' } });
            expect(connect).toHaveBeenCalledExactlyOnceWith(`link:${link.id}`, 'offer');

            // Whoever only knew the password of before starts again
            await call('PATCH', `/shares/${link.id}`, { password: 'another' });
            await expect(offer()).resolves.toMatchObject({ status: 404 });
            await expect(download(link, 1, pass)).resolves.toMatchObject({ status: 404 });
        });

        it('should stop when the link is closed', async () => {
            const link = await share();
            const { pass } = await opened(link);
            await call('DELETE', `/shares/${link.id}`);

            await expect(download(link, 1, pass)).resolves.toMatchObject({ status: 404 });
        });
    });

    describe('who can share', () => {
        it('should not open the links of who can not now, and open them again when it can', async () => {
            const link = await share();
            permissions.mockResolvedValue(new Set(['use']));
            await expect(open(link)).resolves.toMatchObject({ status: 404 });
            await expect(call('GET', '/admin/links')).resolves.toMatchObject({ body: [{ paused: true }] });

            permissions.mockResolvedValue(new Set(['use', 'sharing:manage']));
            await expect(open(link)).resolves.toMatchObject({ status: 200 });
        });

        it('should let who can not anymore see and close its links, and nothing else', async () => {
            const link = await share();
            closed.push('sharing:manage');

            const refused = [
                call('POST', '/shares', { title: 'a', password: null, expiresAt: null, folderId: folder }),
                call('POST', '/shares/check', { folderId: folder }),
                call('PATCH', `/shares/${link.id}`, { note: 'a' }),
                call('PATCH', `/shares/${link.id}/files`, { add: [id(1)] }),
            ];
            for (const { status } of await Promise.all(refused)) {
                expect(status).toBe(403);
            }
            await expect(call('GET', '/shares')).resolves.toMatchObject({ body: [{ id: link.id }] });
            await expect(call('DELETE', `/shares/${link.id}`)).resolves.toMatchObject({ status: 204 });
        });

        it('should have a limit of links that open', async () => {
            limitsOf.mockResolvedValue({ quota: 100, maxFile: null, maxLinks: 1 });
            const link = await share({ expiresAt: inDays(1) });
            const another = () =>
                call('POST', '/shares', { title: 'a', password: null, expiresAt: null, folderId: folder });
            await expect(another()).resolves.toMatchObject({ status: 409, body: { code: 'TOO_MANY_LINKS' } });

            // The ones that ended do not count
            await database.query(`update shares set expires_at = now() where id = $1`, [link.id]);
            await expect(another()).resolves.toMatchObject({ status: 201 });
            await expect(another()).resolves.toMatchObject({ status: 409 });
        });
    });

    describe('links of everybody', () => {
        it('should show them without saying how to open them', async () => {
            const link = await share({ password: 'open sesame', expiresAt: inDays(1) });
            await opened(link, 'open sesame');

            const { body } = await call('GET', '/admin/links');
            expect(body).toStrictEqual([
                {
                    id: link.id,
                    title: 'Ariete',
                    owner: { id: ADA, name: 'Ada' },
                    files: 2,
                    size: 40,
                    createdAt: expect.any(String),
                    expiresAt: expect.any(String),
                    expired: false,
                    paused: false,
                    hasPassword: true,
                    opened: 1,
                    openedAt: expect.any(String),
                },
            ]);
        });

        it('should close one for ever, and its owner knows why', async () => {
            const link = await share();
            const close = () => call('POST', `/admin/links/${link.id}/close`, { reason: ' Too much ' });

            await expect(close()).resolves.toMatchObject({ status: 204 });
            await expect(close()).resolves.toMatchObject({ status: 404 });
            await expect(open(link)).resolves.toMatchObject({ status: 404 });
            await expect(call('GET', '/shares')).resolves.toMatchObject({
                body: [{ closed: { by: 'admin', reason: 'Too much' } }],
            });
            await expect(call('PATCH', `/shares/${link.id}`, { note: 'a' })).resolves.toMatchObject({
                status: 409,
                body: { code: 'SHARE_CLOSED' },
            });
            expect(note).toHaveBeenCalledExactlyOnceWith({
                actor: ADA,
                action: 'link.close',
                target: ADA,
                details: { link: link.id, title: 'Ariete' },
            });
        });

        it('should close all the ones of someone', async () => {
            await share();
            await share();

            await expect(call('POST', `/admin/people/${ADA}/links`, {})).resolves.toMatchObject({ status: 204 });
            await expect(call('GET', '/admin/links')).resolves.toMatchObject({ body: [] });
            expect(note).toHaveBeenCalledWith(
                expect.objectContaining({ action: 'person.links', target: ADA, details: { count: 2 } }),
            );
        });

        it('should ask for the permission of each part', async () => {
            closed.push('links:manage', 'claims:manage');

            await expect(call('GET', '/admin/links')).resolves.toMatchObject({ status: 200 });
            await expect(call('GET', '/admin/claims')).resolves.toMatchObject({ status: 200 });
            for (const path of [`links/${id(9)}/close`, `people/${ADA}/links`, `claims/${id(9)}/decision`]) {
                await expect(call('POST', `/admin/${path}`, {})).resolves.toMatchObject({ status: 403 });
            }
            await expect(call('DELETE', `/admin/claims/${id(9)}/block`)).resolves.toMatchObject({ status: 403 });
        });
    });

    describe('claims', () => {
        const read = async ({ url }: ClaimReceipt) => {
            const { pathname, hash } = new URL(url);

            return call('POST', pathname, { key: hash.slice(1) });
        };
        const decide = (claimId: string, accept: boolean) =>
            call('POST', `/admin/claims/${claimId}/decision`, { accept, answer: 'Because' });

        it('should close nothing until somebody decides, and tell who claimed', async () => {
            const link = await share();
            const receipt = (await claim(link, { fileIds: [id(1)] })).body as ClaimReceipt;
            await expect(claims.pending()).resolves.toBe(1);
            await expect(open(link)).resolves.toMatchObject({ status: 200 });
            await expect(read(receipt)).resolves.toMatchObject({ body: { state: 'open' } });

            const [found] = await listed();
            expect(found).toStrictEqual({
                id: expect.any(String),
                state: 'open',
                reason: 'copyright',
                name: 'Eve',
                email: 'eve@example.com',
                work: 'Song',
                text: 'It is mine',
                createdAt: expect.any(String),
                blocking: false,
                claimed: ['1.mp3'],
                share: {
                    id: link.id,
                    title: 'Ariete',
                    owner: 'Ada',
                    files: ['1.mp3', '2.mp3'],
                    count: 2,
                    closed: false,
                },
            });

            await expect(decide(found.id, true)).resolves.toMatchObject({ status: 204 });
            await expect(decide(found.id, false)).resolves.toMatchObject({ body: { code: 'CLAIM_DECIDED' } });
            await expect(open(link)).resolves.toMatchObject({ status: 404 });
            const { body } = await read(receipt);
            expect(body as ClaimStatus).toStrictEqual({
                state: 'accepted',
                answer: 'Because',
                createdAt: expect.any(String),
                decidedAt: expect.any(String),
            });
            // Its owner knows why, and not who
            await expect(call('GET', '/shares')).resolves.toMatchObject({
                body: [{ closed: { by: 'claim', reason: 'Because' } }],
            });
        });

        it('should not let the same files be shared again, in any link, until it is lifted', async () => {
            const link = await share();
            const other = await share();
            await claim(link, { fileIds: [id(1)] });
            const [{ id: claimId }] = await listed();
            await decide(claimId, true);

            await expect(names(other)).resolves.toStrictEqual(['2.mp3']);
            await expect(names(await share())).resolves.toStrictEqual(['2.mp3']);
            await expect(call('POST', '/shares/check', { folderId: folder })).resolves.toMatchObject({
                body: { files: 1, blocked: 1 },
            });

            await expect(call('DELETE', `/admin/claims/${claimId}/block`)).resolves.toMatchObject({ status: 204 });
            await expect(call('DELETE', `/admin/claims/${claimId}/block`)).resolves.toMatchObject({ status: 404 });
            await expect(names(other)).resolves.toStrictEqual(['1.mp3', '2.mp3']);
            await expect(open(link)).resolves.toMatchObject({ status: 404 });
        });

        it('should be about all of them when it does not say which', async () => {
            const link = await share();
            await claim(link);
            await decide((await listed())[0].id, true);

            await expect(listed()).resolves.toMatchObject([{ claimed: ['1.mp3', '2.mp3'], blocking: true }]);
        });

        it('should leave the link as it was when it is refused', async () => {
            const link = await share();
            const receipt = (await claim(link, { reason: 'other', name: undefined, email: undefined, work: undefined }))
                .body as ClaimReceipt;
            await decide((await listed())[0].id, false);

            await expect(open(link)).resolves.toMatchObject({ status: 200 });
            await expect(read(receipt)).resolves.toMatchObject({ body: { state: 'rejected' } });
            await expect(read({ url: `${receipt.url}a` })).resolves.toMatchObject({ status: 404 });
            await expect(decide(id(9), true)).resolves.toMatchObject({ status: 404 });
        });

        it.each([{ name: undefined }, { text: ' ' }, { email: 'eve' }, { truthful: false }, { reason: 'spam' }])(
            'should refuse %j',
            async (more) => {
                await expect(claim(await share(), more)).resolves.toMatchObject({ status: 400 });
            },
        );

        it('should only be for who has the link, and about its files', async () => {
            await add(3, []);
            const link = await share();

            await expect(claim(link, { secret: 'other' })).resolves.toMatchObject({ status: 404 });
            await expect(claim(link, { fileIds: [id(1), id(3)] })).resolves.toMatchObject({ status: 404 });
            await expect(listed()).resolves.toStrictEqual([]);
        });

        it('should have a limit in each link, and among all of them', async () => {
            const link = await share({ password: 'open sesame' });

            for (let number = 0; number < 3; number++) {
                await expect(claim(link)).resolves.toMatchObject({ status: 201 });
            }

            await expect(claim(link)).resolves.toMatchObject({ status: 429, body: { code: 'TOO_MANY_CLAIMS' } });
            const other = await share();
            await expect(claim(other)).resolves.toMatchObject({ status: 201 });

            await database.query(
                `insert into claims (id, share_id, reason, text)
                 select gen_random_uuid(), $1, 'other', 'a' from generate_series(1, 16)`,
                [link.id],
            );
            await expect(claim(other)).resolves.toMatchObject({ status: 429 });
        });

        it('should forget who claimed one year after the answer', async () => {
            await claim(await share());
            const [{ id: claimId }] = await listed();
            await decide(claimId, true);
            await claims.clean();
            await expect(listed()).resolves.toMatchObject([{ name: 'Eve' }]);

            await database.query(`update claims set decided_at = now() - interval '366 days'`);
            await claims.clean();
            const [old] = await listed();
            expect(old).toMatchObject({ text: '', answer: 'Because', blocking: true });
            expect(old).not.toHaveProperty('name');
            expect(old).not.toHaveProperty('email');
        });
    });
});
