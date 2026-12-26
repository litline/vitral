import { ADA, BOB } from '@mocks/database.mock';
import { getLoggerService } from '@mocks/logger-service.mock';
import { getGuard, serve } from '@mocks/serve.mock';

import { AdminController } from './admin.controller';

describe('AdminController', () => {
    const people = {
        save: vi.fn(),
        list: vi.fn(),
        names: vi.fn(),
        setQuota: vi.fn(),
        settings: vi.fn(),
        setSettings: vi.fn(),
    };
    const quota = { of: vi.fn(), reserve: vi.fn(), limits: vi.fn(), setLimits: vi.fn(), used: vi.fn() };
    const access = { get: vi.fn() };
    const blockIo = { stats: vi.fn() };
    const logger = getLoggerService();

    const open = async (guard = getGuard()) =>
        (await serve(new AdminController(people, quota, access, blockIo, guard, logger))).call;

    it('should be only for who administrates', async () => {
        const call = await open(getGuard(['configure']));

        await expect(call('GET', '/admin/people')).resolves.toMatchObject({ status: 403 });
        expect(people.list).not.toHaveBeenCalled();
    });

    it('should change the quota of someone, and leave it written', async () => {
        const call = await open();

        await expect(call('PUT', `/admin/people/${BOB}/quota`, { quota: 5 })).resolves.toMatchObject({ status: 204 });
        await expect(call('PUT', `/admin/people/${BOB}/quota`, { quota: null })).resolves.toMatchObject({
            status: 204,
        });
        await expect(call('PUT', `/admin/people/${BOB}/quota`, { quota: -1 })).resolves.toMatchObject({ status: 400 });
        expect(people.setQuota.mock.calls).toStrictEqual([
            [BOB, 5],
            [BOB, null],
        ]);
        expect(logger.audit).toHaveBeenCalledWith('quota.update', { user: ADA, target: BOB, quota: 5 });
    });

    it('should show the space, also when Block IO does not say it', async () => {
        const call = await open();
        quota.limits.mockResolvedValue({ limit: 10, defaultQuota: 5 });
        quota.used.mockResolvedValue(3);

        blockIo.stats.mockResolvedValueOnce({ storedSize: 2, volumeFreeSize: 8 });
        await expect(call('GET', '/admin/storage')).resolves.toMatchObject({
            body: { limit: 10, defaultQuota: 5, used: 3, stored: 2, free: 8 },
        });

        blockIo.stats.mockRejectedValueOnce(new Error('down'));
        const { body } = await call('GET', '/admin/storage');
        expect(body).toStrictEqual({ limit: 10, defaultQuota: 5, used: 3 });
    });

    it('should change the limits', async () => {
        const call = await open();

        await expect(call('PUT', '/admin/storage', { limit: 9 })).resolves.toMatchObject({ status: 204 });
        await expect(call('PUT', '/admin/storage', {})).resolves.toMatchObject({ status: 400 });
        expect(quota.setLimits).toHaveBeenCalledExactlyOnceWith({ limit: 9 });
    });

    it('should show people and access', async () => {
        const call = await open();
        const names = new Map([[ADA, 'Ada']]);
        people.list.mockResolvedValue([{ id: ADA }]);
        people.names.mockResolvedValue(names);
        access.get.mockResolvedValue({ application: 'vitral', permissions: [] });

        await expect(call('GET', '/admin/people')).resolves.toMatchObject({ body: [{ id: ADA }] });
        await expect(call('GET', '/admin/access')).resolves.toMatchObject({ body: { application: 'vitral' } });
        expect(access.get).toHaveBeenCalledWith(names);
    });
});
