import { getLoggerService } from '@mocks/logger-service.mock';
import { ADA } from '@mocks/database.mock';
import { getGuard, serve } from '@mocks/serve.mock';

import { IAccessService } from '../../access';
import { ValidateOrigin } from '../../crosscutting/common/middlewares/validate-origin.middleware';

import { IOAuthService, ISessionService } from '../interfaces';
import { Guard } from '../middlewares/guard.middleware';
import { AuthController } from './auth.controller';
import { MeController } from './me.controller';

const PUBLIC_URL = 'http://localhost:4300';
const login = { state: 's', nonce: 'n', verifier: 'v' };
const ada = { id: ADA, name: 'Ada' };

describe('AuthController', () => {
    const oauthService = {
        login: vi.fn<IOAuthService['login']>(),
        callback: vi.fn<IOAuthService['callback']>(),
        refresh: vi.fn<IOAuthService['refresh']>(),
        logout: vi.fn<IOAuthService['logout']>(),
    };
    const sessionService = {
        create: vi.fn<ISessionService['create']>(),
        get: vi.fn<ISessionService['get']>(),
        delete: vi.fn<ISessionService['delete']>(),
        clean: vi.fn<ISessionService['clean']>(),
    };
    const peopleService = { save: vi.fn() };
    let call: Awaited<ReturnType<typeof serve>>['call'];

    beforeEach(async () => {
        oauthService.login.mockResolvedValue({ url: 'http://ory/auth', login });
        oauthService.callback.mockResolvedValue({ user: ada, tokens: { idToken: 'id' } });
        oauthService.logout.mockResolvedValue('http://ory/logout');
        sessionService.create.mockResolvedValue('token');
        ({ call } = await serve(
            new AuthController(
                oauthService,
                sessionService,
                peopleService,
                { publicUrl: PUBLIC_URL },
                new ValidateOrigin({ publicUrl: PUBLIC_URL, allowedOrigins: [] } as never),
                getLoggerService(),
            ),
        ));
    });

    it('should enter and go back where the user was', async () => {
        const start = await call('GET', '/auth/login?back=/admin');
        expect(start.status).toBe(303);
        expect(start.headers.get('location')).toBe('http://ory/auth');
        const kept = start.headers.get('set-cookie')!;
        expect(kept).toContain('HttpOnly');

        const end = await call('GET', '/auth/callback?code=1&state=s', undefined, { cookie: kept.split(';')[0] });

        expect(oauthService.callback).toHaveBeenCalledWith(
            new URL(`${PUBLIC_URL}/auth/callback?code=1&state=s`),
            login,
        );
        expect(peopleService.save).toHaveBeenCalledWith(ada);
        expect(end.headers.get('location')).toBe('/admin');
        expect(end.headers.getSetCookie()).toStrictEqual([
            expect.stringMatching(/^vitral_login=;/),
            expect.stringMatching(/^vitral_session=token;.*HttpOnly; SameSite=Lax/),
        ]);
    });

    it('should go back to the start when something fails', async () => {
        const without = await call('GET', '/auth/callback?code=1');
        expect(without.headers.get('location')).toBe('/?login=failed');

        oauthService.callback.mockRejectedValue(new Error('state'));
        const cookie = `vitral_login=${encodeURIComponent(JSON.stringify({ ...login, back: '/' }))}`;
        const wrong = await call('GET', '/auth/callback?error=access_denied', undefined, { cookie });
        expect(wrong.headers.get('location')).toBe('/?login=failed');
        expect(sessionService.create).not.toHaveBeenCalled();
    });

    it('should close both sessions, only from our screens', async () => {
        const headers = { cookie: 'vitral_session=token' };
        const foreign = await call('POST', '/auth/logout', undefined, { ...headers, origin: 'http://evil.example' });
        expect(foreign.status).toBe(403);
        expect(sessionService.delete).not.toHaveBeenCalled();

        sessionService.delete.mockResolvedValue('id');
        const ours = await call('POST', '/auth/logout', undefined, { ...headers, origin: PUBLIC_URL });
        expect(sessionService.delete).toHaveBeenCalledWith('token');
        expect(oauthService.logout).toHaveBeenCalledWith('id');
        expect(ours.headers.get('location')).toBe('http://ory/logout');
        expect(ours.headers.get('set-cookie')).toMatch(/^vitral_session=;/);
    });
});

describe('MeController', () => {
    it('should answer who is there and what it can do', async () => {
        const permissions = { use: false, configure: false };
        const setSettings = vi.fn();
        const { call } = await serve(
            new MeController(
                getGuard(),
                { permissions: vi.fn().mockResolvedValue(permissions) },
                { of: vi.fn().mockResolvedValue({ limit: 2, used: 1 }) },
                { settings: vi.fn().mockResolvedValue({ removeLocation: true }), setSettings },
                { authUrl: 'http://bia' },
            ),
        );

        await expect(call('GET', '/me')).resolves.toMatchObject({
            status: 200,
            body: { ...ada, permissions, quota: { limit: 2, used: 1 }, authUrl: 'http://bia', removeLocation: true },
        });
        await expect(call('PATCH', '/me', { removeLocation: false })).resolves.toMatchObject({ status: 204 });
        expect(setSettings).toHaveBeenCalledWith(expect.any(String), { removeLocation: false });
        await expect(call('PATCH', '/me', { quota: 1 })).resolves.toMatchObject({ status: 400 });
    });
});

describe('Guard', () => {
    const get = vi.fn<ISessionService['get']>();
    const permissions = vi.fn<IAccessService['permissions']>();
    const guard = new Guard({ get }, { permissions }, { publicUrl: PUBLIC_URL });
    const ask = async (name: 'session' | 'use' | 'configure') => {
        const { call } = await serve({
            path: '/',
            middlewares: { before: [guard[name]] },
            routes: [{ method: 'get' as never, action: (_request, response) => void response.json(response.locals) }],
        });

        return call('GET', '/', undefined, { cookie: 'vitral_session=token' });
    };

    it('should ask to log in without a session', async () => {
        get.mockResolvedValue(undefined);

        await expect(ask('session')).resolves.toMatchObject({ status: 401 });
        expect(get).toHaveBeenCalledWith('token');
    });

    it('should check the permission of the route', async () => {
        const session = { id: 'session', user: ada };
        get.mockResolvedValue(session);
        permissions.mockResolvedValue({ use: true, configure: false });

        await expect(ask('use')).resolves.toMatchObject({ status: 200, body: { session } });
        await expect(ask('configure')).resolves.toMatchObject({ status: 403 });

        permissions.mockResolvedValue({ use: false, configure: false });
        await expect(ask('session')).resolves.toMatchObject({ status: 200 });
        await expect(ask('use')).resolves.toMatchObject({ status: 403 });
    });

    it('should not let in when it can not be checked', async () => {
        get.mockResolvedValue({ id: 'session', user: ada });
        permissions.mockRejectedValue(new Error('down'));

        await expect(ask('use')).resolves.toMatchObject({ status: 500 });
    });
});
