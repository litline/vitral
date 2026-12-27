import { TestBed } from '@angular/core/testing';

import { LlTheme } from '@litline/design/core';

import { ADA_ME, getApi } from '@mocks/api.mock';
import { provideAppTesting } from '@mocks/app-testing.mock';
import { APK, EXE, INSTALLERS, WINDOWS } from '@mocks/installers.mock';
import { getScreen } from '@mocks/screen.mock';

import { InstallersStore } from '@common/stores/installers.store';
import { SessionStore } from '@common/stores/session.store';

import { Settings } from './settings';

describe('Settings', () => {
    const api = getApi();
    const open = async () => {
        api.me.mockResolvedValue(ADA_ME);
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
        expect(screen.all('app-get-app a[ll-button]').map((link) => link.getAttribute('href'))).toStrictEqual([EXE.url]);
        expect(screen.all(`app-get-app a[href="${APK.url}"]`)).toHaveLength(1);

        document.body.replaceChildren();
        TestBed.resetTestingModule();
        vi.stubGlobal('isTauri', true);
        const app = await open();
        expect(app.all('app-get-app')).toHaveLength(0);
        expect(app.text()).toContain('Ya la estás usando');
    });
});
