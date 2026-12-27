import { ADA, addPeople, BOB, getDatabase } from '@mocks/database.mock';
import { getLoggerService } from '@mocks/logger-service.mock';

import { IAccessState } from '../access';
import { ProfileService } from '../people/services/profile.service';

import { AccessHistoryService } from './services/access-history.service';
import { ActivityService } from './services/activity.service';

describe('Activity', () => {
    let database: Awaited<ReturnType<typeof getDatabase>>;
    let activity: ActivityService;
    let history: AccessHistoryService;
    let profiles: ProfileService;
    const logger = getLoggerService();

    const state = (all: Record<string, [IAccessState['profiles'][number]['permissions'], ...string[]]>) => ({
        application: 'vitral',
        others: [],
        profiles: Object.entries(all).map(([name, [permissions, ...members]]) => ({
            name,
            permissions,
            members: [
                ...members.map((id) => ({ id, kind: 'user' as const })),
                { id: 'family', kind: 'group' as const },
            ],
        })),
    });
    /** Without what changes in each run, the oldest first */
    const written = async () =>
        (await activity.list()).items
            .map(({ action, actor, target, details }) => ({
                action,
                ...(actor && { by: actor.name ?? actor.id }),
                ...(target && { to: target.name ?? target.id }),
                ...details,
            }))
            .reverse();

    beforeAll(async () => (database = await getDatabase()));
    afterAll(() => database.close());
    beforeEach(async () => {
        await database.query('truncate users, activity, access_seen, profiles cascade');
        await addPeople(database);
        activity = new ActivityService(database, logger);
        profiles = new ProfileService(database);
        history = new AccessHistoryService(database, activity, profiles);
    });

    it('should say who did what to whom, by pages, and also in the logs', async () => {
        for (let index = 0; index < 52; index++) {
            await activity.note({ action: 'person.limits', actor: ADA, target: BOB, details: { quota: index } });
        }

        const first = await activity.list();
        expect(first.items).toHaveLength(50);
        expect(first.items[0]).toStrictEqual({
            id: expect.any(Number),
            at: expect.any(String),
            action: 'person.limits',
            actor: { id: ADA, name: 'Ada' },
            target: { id: BOB, name: 'Bob' },
            details: { quota: 51 },
        });
        const second = await activity.list(first.next);
        expect(second.items.map(({ details }) => details)).toStrictEqual([{ quota: 1 }, { quota: 0 }]);
        expect(second).not.toHaveProperty('next');
        expect(logger.audit).toHaveBeenCalledWith('person.limits', { user: ADA, target: BOB, quota: 0 });
    });

    it('should also say when another application is let in', async () => {
        await history.see(state({ user: [['use'], ADA] }));
        const [user] = state({ user: [['use'], ADA] }).profiles;
        const members = [...user.members, { id: 'surco', kind: 'application' as const }];
        await history.see({ application: 'vitral', others: [], profiles: [{ ...user, members }] }, ADA);

        await expect(written()).resolves.toStrictEqual([
            { action: 'member.update', by: 'Ada', to: 'ServiceAccount:surco', added: ['user'], removed: [] },
        ]);
    });

    it('should forget what is more than one year old', async () => {
        await activity.note({ action: 'limits.update', actor: ADA });
        await activity.clean();
        await expect(written()).resolves.toHaveLength(1);

        await database.query(`update activity set at = now() - interval '366 days'`);
        await activity.clean();
        await expect(written()).resolves.toStrictEqual([]);
    });

    it('should not write what there was the first time', async () => {
        await history.see(state({ user: [['use'], ADA] }), ADA);
        await history.see(state({ user: [['use'], ADA] }), ADA);

        await expect(written()).resolves.toStrictEqual([]);
    });

    it('should write what changes in Keto, and who said that it did it', async () => {
        await history.see(state({ user: [['use'], ADA] }));
        await history.see(state({ user: [['use', 'uploads:manage'], ADA, BOB], friends: [['use'], BOB] }), ADA);
        await history.see(state({ user: [['use', 'uploads:manage'], ADA], friends: [['use'], BOB] }));

        await expect(written()).resolves.toStrictEqual([
            { action: 'profile.update', by: 'Ada', profile: 'user', added: ['uploads:manage'], removed: [] },
            { action: 'profile.create', by: 'Ada', profile: 'friends', added: ['use'], removed: [] },
            { action: 'member.update', by: 'Ada', to: 'Bob', added: ['user', 'friends'], removed: [] },
            { action: 'member.update', to: 'Bob', added: [], removed: ['user'] },
        ]);
    });

    it('should forget the limits of a profile that is deleted, without telling who had it', async () => {
        const limits = { quota: 1, maxFile: null, maxLinks: null };
        await profiles.save('friends', { title: 'Friends', limits });
        await profiles.save('user', { title: null, limits });
        await history.see(state({ user: [['use'], ADA], friends: [['use'], BOB] }));
        await history.see(state({ user: [['use'], ADA] }), ADA);

        await expect(written()).resolves.toStrictEqual([{ action: 'profile.delete', by: 'Ada', profile: 'friends' }]);
        await expect(profiles.all()).resolves.toStrictEqual(new Map([['user', { limits }]]));
    });
});
