import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';

import { ADA_ME, getApi } from '@mocks/api.mock';
import { provideAppTesting } from '@mocks/app-testing.mock';

import { SessionStore } from '@common/stores/session.store';

import { TransfersStore } from '../transfers/transfers.store';

import { Layout } from './layout';

describe('Layout', () => {
    const api = getApi();
    const render = async (login?: string) => {
        TestBed.configureTestingModule({ providers: provideAppTesting(api) });
        await TestBed.inject(SessionStore).load();
        const fixture = TestBed.createComponent(Layout);
        fixture.componentRef.setInput('login', login);
        await fixture.whenStable();

        return fixture.nativeElement as HTMLElement;
    };

    it('should let whoever has no session enter', async () => {
        api.me.mockRejectedValue({ status: 401 });
        const element = await render('failed');

        expect(element.querySelector('a[href="/auth/login"]')).not.toBeNull();
        expect(element.textContent).toContain('No se ha podido entrar');
        expect(element.querySelector('app-account-menu button')).toBeNull();
    });

    it.each([true, false])('should say that it goes on in the browser only in the app: %s', async (app) => {
        vi.stubGlobal('isTauri', app);
        api.me.mockRejectedValue({ status: 401 });
        const element = await render('failed');
        const enter = element.querySelector<HTMLAnchorElement>('a[href="/auth/login"]')!;
        enter.addEventListener('click', (event) => event.preventDefault());
        enter.click();

        await vi.waitFor(() => expect(element.textContent!.includes('Sigue en tu navegador')).toBe(app));
        expect(element.textContent!.includes('No se ha podido entrar')).toBe(!app);
        vi.unstubAllGlobals();
    });

    it.each([
        ['/tags', true],
        ['/folders/a', false],
    ])('should take what is shared from %s to the files: %s', async (url, moves) => {
        api.me.mockResolvedValue(ADA_ME);
        await render();
        const router = TestBed.inject(Router);
        const navigate = vi.spyOn(router, 'navigate').mockResolvedValue(true);
        vi.spyOn(router, 'url', 'get').mockReturnValue(url);
        TestBed.inject(TransfersStore).given.set({ files: [], handles: [] });
        TestBed.tick();

        expect(navigate.mock.calls).toStrictEqual(moves ? [[['/']]] : []);
    });

    it('should explain that it has no permission, and let it log out', async () => {
        api.me.mockResolvedValue({ ...ADA_ME, permissions: { use: false, configure: false } });
        const element = await render();

        expect(element.textContent).toContain('ada@example.com');
        expect(element.querySelector('form')?.getAttribute('action')).toBe('/auth/logout');
        expect(element.querySelector('router-outlet')).toBeNull();
    });

    it('should try again when the server fails', async () => {
        api.me.mockRejectedValue({ status: 503 });
        const element = await render();
        api.me.mockResolvedValue(ADA_ME);
        element.querySelector<HTMLButtonElement>('main button')!.click();

        await vi.waitFor(() => expect(TestBed.inject(SessionStore).state()).toBe('ready'));
    });
});
