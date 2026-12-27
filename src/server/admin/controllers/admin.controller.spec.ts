import { ADA, BOB } from '@mocks/database.mock';
import { getLoggerService } from '@mocks/logger-service.mock';
import { getGuard, serve } from '@mocks/serve.mock';

import { Permission } from '../../../package';

import { AdminService } from '../services/admin.service';
import { AdminController } from './admin.controller';

const NOTHING = { quota: null, maxFile: null, maxLinks: null };
const PEOPLE: Permission[] = ['people:view', 'people:manage', 'members', 'configure'];

describe('AdminController', () => {
    const people = { list: vi.fn(), setLimits: vi.fn() };
    const profiles = { all: vi.fn(), save: vi.fn() };
    const quota = { limits: vi.fn(), setLimits: vi.fn(), used: vi.fn() };
    const access = { state: vi.fn(), permissions: vi.fn(), forget: vi.fn() };
    const history = { see: vi.fn() };
    const activity = { note: vi.fn(), list: vi.fn(), clean: vi.fn() };
    const blockIo = { stats: vi.fn() };

    const open = async (guard = getGuard()) => {
        const service = new AdminService(access, history, people, profiles, quota);
        const controller = new AdminController(
            service,
            people,
            profiles,
            quota,
            activity,
            blockIo,
            guard,
            getLoggerService(),
        );

        return (await serve(controller)).call;
    };

    beforeEach(() => {
        [people, profiles, quota, access, history, activity].forEach((mocks) =>
            Object.values(mocks).forEach((mock) => mock.mockReset()),
        );
        quota.limits.mockResolvedValue({ limit: 10, defaultQuota: 5, maxFile: null, maxLinks: 7 });
        profiles.all.mockResolvedValue(
            new Map([['friends', { title: 'Friends', limits: { ...NOTHING, quota: 8, maxLinks: 2 } }]]),
        );
        access.state.mockResolvedValue({
            application: 'vitral',
            others: [],
            profiles: [
                { name: 'friends', permissions: ['use'], members: [{ id: ADA, kind: 'user' }] },
                { name: 'user', permissions: ['use'], members: [{ id: ADA, kind: 'group' }] },
            ],
        });
    });

    it.each<[Permission[], string, string, object?]>([
        [['people:view'], 'GET', '/people'],
        [['people:view'], 'GET', `/people/${BOB}/permissions`],
        [['people:manage'], 'PUT', `/people/${BOB}/limits`, NOTHING],
        [['people:view'], 'GET', '/access'],
        [['members'], 'POST', '/access'],
        [['configure'], 'PUT', '/profiles/friends', { title: null, limits: NOTHING }],
        [['storage:view'], 'GET', '/storage'],
        [['storage:manage'], 'PUT', '/storage', { limit: 1 }],
        [['activity:view'], 'GET', '/activity'],
    ])('should ask for %j to %s %s', async (closed, method, path, body) => {
        const call = await open(getGuard(closed));

        await expect(call(method, `/admin${path}`, body)).resolves.toMatchObject({ status: 403 });
    });

    it('should let who only has another part see that one', async () => {
        quota.used.mockResolvedValue(1);
        blockIo.stats.mockResolvedValue(undefined);
        const call = await open(getGuard([...PEOPLE, 'storage:manage']));

        await expect(call('GET', '/admin/storage')).resolves.toMatchObject({ status: 200 });
    });

    it('should show people with their profiles and the limits that count', async () => {
        people.list.mockResolvedValue([
            { id: ADA, own: { ...NOTHING, quota: 1 } },
            { id: BOB, own: NOTHING },
        ]);
        access.permissions.mockResolvedValue(new Set(['use']));
        const call = await open();

        const { body } = await call('GET', '/admin/people');
        expect(body).toMatchObject([
            { id: ADA, profiles: ['friends'], limits: { quota: 1, maxFile: null, maxLinks: 2 } },
            { id: BOB, profiles: [], limits: { quota: 5, maxFile: null, maxLinks: 7 } },
        ]);
        await expect(call('GET', `/admin/people/${BOB}/permissions`)).resolves.toMatchObject({ body: ['use'] });
    });

    it('should change the limits of someone, and leave it written', async () => {
        const call = await open();
        const limits = { quota: 5, maxFile: null, maxLinks: 0 };

        await expect(call('PUT', `/admin/people/${BOB}/limits`, limits)).resolves.toMatchObject({ status: 204 });
        expect(people.setLimits).toHaveBeenCalledExactlyOnceWith(BOB, limits);
        expect(activity.note).toHaveBeenCalledExactlyOnceWith({
            action: 'person.limits',
            actor: ADA,
            target: BOB,
            details: limits,
        });

        for (const wrong of [{ quota: 5 }, { ...limits, quota: -1 }, { ...limits, maxLinks: 1.5 }]) {
            await expect(call('PUT', `/admin/people/${BOB}/limits`, wrong)).resolves.toMatchObject({ status: 400 });
        }
    });

    it('should show the profiles with their titles, and see what has changed', async () => {
        const call = await open();

        await expect(call('GET', '/admin/access')).resolves.toMatchObject({
            body: {
                profiles: [
                    { name: 'friends', title: 'Friends', limits: { quota: 8 } },
                    { name: 'user', limits: NOTHING },
                ],
            },
        });
        expect(history.see).toHaveBeenLastCalledWith(expect.anything(), undefined);
        expect(access.forget).not.toHaveBeenCalled();

        await expect(call('POST', '/admin/access')).resolves.toMatchObject({ body: { application: 'vitral' } });
        expect(access.forget).toHaveBeenCalledOnce();
        expect(history.see).toHaveBeenLastCalledWith(expect.anything(), ADA);
    });

    it('should save the title and the limits of a profile', async () => {
        const call = await open();
        const update = { title: 'Friends', limits: { ...NOTHING, maxFile: 3 } };

        await expect(call('PUT', '/admin/profiles/friends', update)).resolves.toMatchObject({ status: 204 });
        expect(profiles.save).toHaveBeenCalledExactlyOnceWith('friends', update);
        expect(activity.note).toHaveBeenCalledWith(
            expect.objectContaining({ action: 'profile.limits', details: { profile: 'friends', ...update.limits } }),
        );
        await expect(call('PUT', '/admin/profiles/Friends', update)).resolves.toMatchObject({ status: 400 });
    });

    it('should show the space, also when Block IO does not say it', async () => {
        const call = await open();
        quota.used.mockResolvedValue(3);

        blockIo.stats.mockResolvedValueOnce({ storedSize: 2, volumeFreeSize: 8 });
        await expect(call('GET', '/admin/storage')).resolves.toMatchObject({
            body: { limit: 10, defaultQuota: 5, used: 3, stored: 2, free: 8 },
        });

        blockIo.stats.mockRejectedValueOnce(new Error('down'));
        const { body } = await call('GET', '/admin/storage');
        expect(body).toStrictEqual({ limit: 10, defaultQuota: 5, maxFile: null, maxLinks: 7, used: 3 });
    });

    it('should change the limits of everybody', async () => {
        const call = await open();

        await expect(call('PUT', '/admin/storage', { limit: 9, maxFile: null })).resolves.toMatchObject({
            status: 204,
        });
        await expect(call('PUT', '/admin/storage', {})).resolves.toMatchObject({ status: 400 });
        await expect(call('PUT', '/admin/storage', { limit: null })).resolves.toMatchObject({ status: 400 });
        expect(quota.setLimits).toHaveBeenCalledExactlyOnceWith({ limit: 9, maxFile: null });
    });

    it('should return the activity by pages', async () => {
        activity.list.mockResolvedValue({ items: [], next: 4 });
        const call = await open();

        await expect(call('GET', '/admin/activity')).resolves.toMatchObject({ body: { next: 4 } });
        await call('GET', '/admin/activity?before=4');
        expect(activity.list.mock.calls).toStrictEqual([[undefined], [4]]);
        await expect(call('GET', '/admin/activity?before=a')).resolves.toMatchObject({ status: 400 });
    });
});
