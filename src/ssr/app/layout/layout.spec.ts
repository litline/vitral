import { TestBed } from '@angular/core/testing';

import { ADA_ME, getApi } from '@mocks/api.mock';
import { provideAppTesting } from '@mocks/app-testing.mock';

import { SessionStore } from '@common/stores/session.store';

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
