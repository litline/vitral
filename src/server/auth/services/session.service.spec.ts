import { ADA, addPeople, getDatabase } from '@mocks/database.mock';
import { getLoggerService } from '@mocks/logger-service.mock';

import { IOAuthService } from '../interfaces';
import { SessionService } from './session.service';

const ada = { id: ADA, name: 'Ada', email: 'ada@example.com' };

describe('SessionService', () => {
    let database: Awaited<ReturnType<typeof getDatabase>>;
    let service: SessionService;
    const refresh = vi.fn<IOAuthService['refresh']>();

    const create = () => service.create(ada, { idToken: 'id-1', refreshToken: 'refresh-1' });
    const age = () => database.query(`update sessions set checked_at = now() - interval '20 minutes'`);

    beforeAll(async () => {
        database = await getDatabase();
        await addPeople(database);
    });
    afterAll(() => database.close());
    beforeEach(async () => {
        await database.query('delete from sessions');
        service = new SessionService(database, { refresh }, getLoggerService());
    });

    it('should know who has the cookie, without keeping it', async () => {
        const token = await create();

        await expect(service.get(token)).resolves.toMatchObject({ user: ada });
        await expect(service.get('another')).resolves.toBeUndefined();
        await expect(service.get(undefined)).resolves.toBeUndefined();
        expect(JSON.stringify(await database.query('select * from sessions'))).not.toContain(token);
        expect(refresh).not.toHaveBeenCalled();
    });

    it('should ask Ory after a while, once for all the requests that arrive together', async () => {
        const token = await create();
        await age();
        refresh.mockResolvedValue({ idToken: 'id-2', refreshToken: 'refresh-2' });

        const sessions = await Promise.all([service.get(token), service.get(token), service.get(token)]);

        expect(sessions.every(Boolean)).toBe(true);
        expect(refresh).toHaveBeenCalledExactlyOnceWith('refresh-1');
        await expect(service.get(token)).resolves.toBeDefined();
        await expect(service.delete(token)).resolves.toBe('id-2');
    });

    it('should finish when Ory says that it is over', async () => {
        const token = await create();
        await age();
        refresh.mockResolvedValue(undefined);

        await expect(service.get(token)).resolves.toBeUndefined();
        await expect(database.query('select * from sessions')).resolves.toStrictEqual([]);
    });

    it('should go on when Ory does not answer', async () => {
        const token = await create();
        await age();
        refresh.mockRejectedValue(new TypeError('fetch failed'));

        await expect(service.get(token)).resolves.toBeDefined();
    });

    it('should not come back after closing it', async () => {
        const token = await create();

        await expect(service.delete(token)).resolves.toBe('id-1');
        await expect(service.get(token)).resolves.toBeUndefined();
        await expect(service.delete(token)).resolves.toBeUndefined();
        await expect(service.delete(undefined)).resolves.toBeUndefined();
    });

    it('should clean the ones that are over', async () => {
        const token = await create();
        await database.query(`update sessions set expires_at = now() - interval '1 second'`);

        await expect(service.get(token)).resolves.toBeUndefined();
        await service.clean();
        await expect(database.query('select * from sessions')).resolves.toStrictEqual([]);
    });
});
