import { TestBed } from '@angular/core/testing';

import { LlTheme } from '@litline/design/core';

import { ADA_ME, getApi } from '@mocks/api.mock';
import { provideAppTesting } from '@mocks/app-testing.mock';
import { APK, EXE, INSTALLERS, WINDOWS } from '@mocks/installers.mock';
import { getScreen } from '@mocks/screen.mock';

import { InstallersStore } from '@common/stores/installers.store';
import { SessionStore } from '@common/stores/session.store';

import { version } from '../../../../package.json';

import { Settings } from './settings';

const { getVersion } = vi.hoisted(() => ({ getVersion: vi.fn<() => Promise<string>>() }));

vi.mock('@tauri-apps/api/app', () => ({ getVersion }));

describe('Settings', () => {
    const api = getApi();
    const HEALTH = { code: 200, timestamp: '', uptime: 1 };
    const open = async (server: () => Promise<{ version?: string }> = async () => ({})) => {
        api.me.mockResolvedValue(ADA_ME);
        api.healthCheck.mockImplementation(async () => ({ ...HEALTH, ...(await server()) }));
        api.installers.mockResolvedValue(INSTALLERS);
        vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(WINDOWS);
        TestBed.configureTestingModule({ providers: provideAppTesting(api) });
        await TestBed.inject(SessionStore).load();
        await TestBed.inject(InstallersStore).load();
        const fixture = TestBed.createComponent(Settings);
        document.body.append(fixture.nativeElement);
        await fixture.whenStable();
        const screen = getScreen(fixture);
        await screen.settle();

        return screen;
    };
    afterEach(() => {
        document.body.replaceChildren();
        vi.unstubAllGlobals();
    });

    it('should save as soon as something changes, and go back when it can not', async () => {
        const screen = await open();
        const [toggle] = screen.all('[role=switch]');
        api.updateMe.mockResolvedValueOnce();
        toggle.click();
        await screen.settle();
        expect(api.updateMe).toHaveBeenCalledWith({ removeLocation: true });
        expect(TestBed.inject(SessionStore).me()!.removeLocation).toBe(true);

        let refuse = (_: unknown) => {};
        api.updateMe.mockReturnValueOnce(new Promise((_, reject) => (refuse = reject)));
        toggle.click();
        await screen.settle();
        expect(toggle.getAttribute('aria-checked')).toBe('false');
        refuse({ status: 503 });
        await screen.settle();
        expect(screen.text()).toContain('No se ha podido hacer');
        expect(toggle.getAttribute('aria-checked')).toBe('true');
    });

    it('should change the theme, and say how much space there is', async () => {
        const screen = await open();
        await screen.press('Oscuro');

        expect(TestBed.inject(LlTheme).mode()).toBe('dark');
        expect(screen.all('ll-meter')[0].textContent).toContain('5 GB de 20 GB');
        TestBed.inject(LlTheme).setMode('system');
    });

    it('should offer the app only in a browser', async () => {
        const screen = await open();
        expect(screen.all('app-get-app > a').map((link) => link.getAttribute('href'))).toStrictEqual([EXE.url]);
        expect(screen.all(`app-get-app a[href="${APK.url}"]`)).toHaveLength(1);

        document.body.replaceChildren();
        TestBed.resetTestingModule();
        vi.stubGlobal('isTauri', true);
        getVersion.mockResolvedValue('1.10.0');
        const app = await open();
        expect(app.all('app-get-app')).toHaveLength(0);
        expect(app.text()).toContain('Ya la estás usando');
    });

    describe('The versions', () => {
        const shown = (all: (query: string) => HTMLElement[]) =>
            all('.settings__versions dd').map((one) => one.textContent!.trim());
        const again = () => {
            document.body.replaceChildren();
            TestBed.resetTestingModule();
        };

        it('should say the ones of the page and the server, and warn when they are not the same', async () => {
            const same = await open(async () => ({ version }));
            expect(shown(same.all)).toStrictEqual([version, version]);
            expect(same.all('.settings__old')).toHaveLength(0);
            again();

            const other = await open(async () => ({ version: '9.0.0' }));
            expect(shown(other.all)).toStrictEqual([version, '9.0.0']);
            expect(other.text()).toContain('de otra versión que el servidor');
        });

        it('should say that the server does not answer', async () => {
            const { all } = await open(() => Promise.reject(new Error('Any')));

            expect(shown(all)).toStrictEqual([version, 'No responde']);
            expect(all('.settings__old')).toHaveLength(0);
        });

        it('should say the one of the app, also when it is too old to know it', async () => {
            vi.stubGlobal('isTauri', true);
            getVersion.mockResolvedValue('1.10.0');
            expect(shown((await open()).all)).toStrictEqual([version, '1.10.0']);
            again();

            getVersion.mockRejectedValue('not allowed');
            expect(shown((await open()).all)[1]).toContain('Es antigua');
        });
    });
});
