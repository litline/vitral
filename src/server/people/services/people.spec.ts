import { ADA, addPeople, BOB, getDatabase } from '@mocks/database.mock';

import { PeopleService } from './people.service';
import { ProfileService } from './profile.service';
import { QuotaService } from './quota.service';

describe('People and their space', () => {
    let database: Awaited<ReturnType<typeof getDatabase>>;
    let people: PeopleService;
    let quota: QuotaService;
    const profiles = vi.fn<(userId: string) => Promise<string[]>>();
    const NOTHING = { quota: null, maxFile: null, maxLinks: null };

    const reserve = (user: string, size: number) =>
        quota
            .profiles(user)
            .then((names) => database.transaction((transaction) => quota.reserve(transaction, user, size, names)));
    const file = (owner: string, size: number) =>
        database.query(
            `insert into files (id, owner_id, name, original_name, size, blob_id)
             values (gen_random_uuid(), $1, 'a', 'a', $2, 'b')`,
            [owner, size],
        );
    const upload = (owner: string, size: number) =>
        database.query(
            `insert into uploads (id, owner_id, name, original_name, size, part_size)
             values (gen_random_uuid(), $1, 'a', 'a', $2, 1)`,
            [owner, size],
        );

    beforeAll(async () => (database = await getDatabase()));
    afterAll(() => database.close());
    beforeEach(async () => {
        await database.query('truncate users, settings, profiles cascade');
        await addPeople(database);
        profiles.mockResolvedValue([]);
        people = new PeopleService(database);
        quota = new QuotaService(database, { profiles }, { defaultQuota: 100, storageLimit: 150 });
    });

    it('should count files and uploads', async () => {
        await file(ADA, 60);
        await upload(ADA, 5);
        await file(BOB, 20);

        await expect(quota.of(ADA)).resolves.toStrictEqual({ limit: 100, used: 65, maxFile: null, maxLinks: null });
        await expect(quota.used()).resolves.toBe(85);
        await expect(people.list()).resolves.toMatchObject([
            { id: ADA, name: 'Ada', email: 'ada@example.com', files: 1, used: 65, own: NOTHING },
            { id: BOB, name: 'Bob', files: 1, used: 20 },
        ]);
    });

    it('should tell the other applications from the people', async () => {
        await database.query(`insert into applications (client_id, user_id) values ('surco', $1)`, [BOB]);

        const [ada, bob] = await people.list();
        expect(ada).not.toHaveProperty('application');
        expect(bob).toMatchObject({ id: BOB, application: 'surco' });
    });

    it('should count more than what fits in 32 bits', async () => {
        await file(ADA, 5_000_000_000_000);

        await expect(quota.of(ADA)).resolves.toMatchObject({ used: 5_000_000_000_000 });
    });

    it('should let use the last byte, and no more', async () => {
        await file(ADA, 60);

        await expect(reserve(ADA, 40)).resolves.toBeUndefined();
        await expect(reserve(ADA, 41)).rejects.toMatchObject({ status: 409, code: 'QUOTA_EXCEEDED' });
    });

    it('should stop when there is no space for anybody', async () => {
        await file(ADA, 100);

        await expect(reserve(BOB, 50)).resolves.toBeUndefined();
        await expect(reserve(BOB, 51)).rejects.toMatchObject({ status: 409, code: 'STORAGE_FULL' });
    });

    it('should give someone a quota of its own, and take it back', async () => {
        await people.setLimits(ADA, { ...NOTHING, quota: 7 });
        await expect(quota.of(ADA)).resolves.toMatchObject({ limit: 7, used: 0 });

        await people.setLimits(ADA, { ...NOTHING, quota: null });
        await expect(quota.of(ADA)).resolves.toMatchObject({ limit: 100 });
        await expect(people.setLimits('cccccccc-0000-4000-8000-000000000003', { ...NOTHING, quota: 7 })).rejects.toMatchObject({
            status: 404,
        });
    });

    it('should count the limits of its profiles, the most generous of the ones that say something', async () => {
        const service = new ProfileService(database);
        await service.save('guest', { title: 'Guest', limits: { quota: 10, maxFile: 5, maxLinks: 0 } });
        await service.save('friend', { title: ' ', limits: { quota: 40, maxFile: null, maxLinks: null } });
        await quota.setLimits({ maxFile: 30, maxLinks: 9 });
        await expect(quota.of(ADA)).resolves.toMatchObject({ limit: 100, maxFile: 30, maxLinks: 9 });

        profiles.mockResolvedValue(['guest', 'friend', 'unknown']);
        await expect(quota.of(ADA)).resolves.toMatchObject({ limit: 40, maxFile: 5, maxLinks: 0 });

        // What is said only for someone counts more, also when it is less
        await people.setLimits(ADA, { quota: 3, maxFile: null, maxLinks: 2 });
        await expect(quota.of(ADA)).resolves.toMatchObject({ limit: 3, maxFile: 5, maxLinks: 2 });

        await quota.setLimits({ maxFile: null });
        await expect(quota.limits()).resolves.toMatchObject({ maxFile: null, maxLinks: 9 });
        await expect(service.all()).resolves.toStrictEqual(
            new Map([
                ['guest', { title: 'Guest', limits: { quota: 10, maxFile: 5, maxLinks: 0 } }],
                ['friend', { limits: { quota: 40, maxFile: null, maxLinks: null } }],
            ]),
        );
        await service.delete('guest');
        await expect(quota.of(ADA)).resolves.toMatchObject({ maxFile: null });
    });

    it('should not let in a file that is too big for someone', async () => {
        await people.setLimits(ADA, { ...NOTHING, maxFile: 5 });

        await expect(reserve(ADA, 5)).resolves.toBeUndefined();
        await expect(reserve(ADA, 6)).rejects.toMatchObject({ status: 409, code: 'FILE_TOO_LARGE' });
        await expect(reserve(BOB, 6)).resolves.toBeUndefined();
    });

    it('should prefer the limits of the administration to the ones of the environment', async () => {
        await expect(quota.limits()).resolves.toStrictEqual({
            limit: 150,
            defaultQuota: 100,
            maxFile: null,
            maxLinks: null,
        });

        await quota.setLimits({ defaultQuota: 10 });
        await quota.setLimits({ defaultQuota: 20, limit: 30 });

        await expect(quota.limits()).resolves.toMatchObject({ limit: 30, defaultQuota: 20 });
        await expect(quota.of(ADA)).resolves.toMatchObject({ limit: 20 });
    });

    it('should update the name of who enters again', async () => {
        await people.setLimits(ADA, { ...NOTHING, quota: 7 });
        await people.save({ id: ADA, name: 'Ada L.' });

        await expect(people.names()).resolves.toStrictEqual(
            new Map([
                [ADA, 'Ada L.'],
                [BOB, 'Bob'],
            ]),
        );
        await expect(quota.of(ADA)).resolves.toMatchObject({ limit: 7 });
    });

    it('should remember what each one chooses', async () => {
        await expect(people.settings(ADA)).resolves.toStrictEqual({ removeLocation: false });
        await people.setSettings(ADA, { removeLocation: true });

        await expect(people.settings(ADA)).resolves.toStrictEqual({ removeLocation: true });
        await expect(people.settings(BOB)).resolves.toStrictEqual({ removeLocation: false });
    });
});
