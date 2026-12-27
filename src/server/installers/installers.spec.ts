import { getLoggerService } from '@mocks/logger-service.mock';
import { serve } from '@mocks/serve.mock';

import { InstallersController } from './controllers/installers.controller';
import { InstallerService } from './services/installer.service';

/** The one of the tests that call our own server */
const real = globalThis.fetch;
const URL = 'https://github.com/litline/vitral/releases/download';
const asset = (name: string, state = 'uploaded') => ({
    name,
    state,
    size: 10,
    updated_at: '2026-12-27T10:00:00Z',
    browser_download_url: `${URL}/${name}`,
});
const release = (assets: ReturnType<typeof asset>[], more = {}) => ({ draft: false, prerelease: false, assets, ...more });

describe('Installers', () => {
    const ask = vi.fn<typeof fetch>();
    const answer = (releases: unknown, status = 200) =>
        ask.mockImplementationOnce(async () => Response.json(releases, { status }));
    const names = async (service: InstallerService) => (await service.list()).map(({ name }) => name).sort();
    const create = (installersRepository: string | undefined = 'litline/vitral') => {
        const loggerService = getLoggerService();

        return { loggerService, service: new InstallerService({ installersRepository }, loggerService) };
    };

    beforeEach(() => void vi.useFakeTimers({ toFake: ['Date'] }));
    afterEach(() => {
        vi.useRealTimers();
        vi.unstubAllGlobals();
    });

    it('should say to anybody where each one is in GitHub', async () => {
        const { service } = create();
        const { call } = await serve(new InstallersController(service));
        vi.stubGlobal('fetch', async (url: string, options: RequestInit) =>
            url.startsWith('https://api.github.com/') ? ask(url, options) : real(url, options),
        );
        answer([release([asset('Vitral_1.6.0_amd64.deb')])]);

        await expect(call('GET', '/installers')).resolves.toMatchObject({
            status: 200,
            body: [
                {
                    name: 'Vitral_1.6.0_amd64.deb',
                    system: 'linux',
                    format: 'deb',
                    version: '1.6.0',
                    size: 10,
                    publishedAt: '2026-12-27T10:00:00Z',
                    url: `${URL}/Vitral_1.6.0_amd64.deb`,
                },
            ],
        });
        expect(ask.mock.lastCall![0]).toBe('https://api.github.com/repos/litline/vitral/releases?per_page=30');
    });

    it('should take the last one of each format, whatever its release, and only what is finished', async () => {
        vi.stubGlobal('fetch', ask);
        answer([
            release([asset('Vitral_1.9.0_amd64.deb'), asset('Vitral_1.9.0_x64-setup.exe'), asset('notes.txt')]),
            release([asset('Vitral_1.10.0_amd64.deb'), asset('Vitral_1.10.0_arm64.apk', 'starter')]),
            release([asset('Vitral_1.8.0_arm64.apk'), asset('Vitral_1.8.0_amd64.deb')]),
            release([asset('Vitral_2.0.0_amd64.deb')], { draft: true }),
            release([asset('Vitral_2.0.0_arm64.apk')], { prerelease: true }),
        ]);

        await expect(names(create().service)).resolves.toStrictEqual([
            'Vitral_1.10.0_amd64.deb',
            'Vitral_1.8.0_arm64.apk',
            'Vitral_1.9.0_x64-setup.exe',
        ]);
    });

    it('should ask once in a while, without making anybody wait, and keep what it knows', async () => {
        vi.stubGlobal('fetch', ask);
        const { service, loggerService } = create();
        answer([release([asset('Vitral_1.6.0_amd64.deb')])]);

        // The first ones wait for the same answer
        const first = ['Vitral_1.6.0_amd64.deb'];
        await expect(Promise.all([names(service), names(service)])).resolves.toStrictEqual([first, first]);
        await names(service);
        expect(ask).toHaveBeenCalledTimes(1);

        vi.advanceTimersByTime(10 * 60_000);
        answer({}, 403);
        await expect(names(service)).resolves.toStrictEqual(first);
        await vi.waitFor(() => expect(loggerService.warn).toHaveBeenCalledOnce());
        await expect(names(service)).resolves.toStrictEqual(first);
        expect(ask).toHaveBeenCalledTimes(2);

        vi.advanceTimersByTime(10 * 60_000);
        answer([release([asset('Vitral_1.7.0_amd64.deb')])]);
        await expect(names(service)).resolves.toStrictEqual(first);
        await vi.waitFor(async () => expect(await names(service)).toStrictEqual(['Vitral_1.7.0_amd64.deb']));
    });

    it('should offer nothing without a repository, or when GitHub has never answered', async () => {
        vi.stubGlobal('fetch', ask);
        await expect(create('').service.list()).resolves.toStrictEqual([]);
        expect(ask).not.toHaveBeenCalled();

        ask.mockRejectedValueOnce(new Error('down'));
        await expect(create().service.list()).resolves.toStrictEqual([]);
    });
});
