import { TestBed } from '@angular/core/testing';

import { LcDialog } from '@xutyxd/lucernario/dialog';

import { ADA_ME, getApi } from '@mocks/api.mock';
import { provideAppTesting } from '@mocks/app-testing.mock';

import { LEAVING } from '../../leaving.token';
import { SessionStore } from '../../stores/session.store';

import { AccountMenu } from './account-menu';

describe('AccountMenu', () => {
    const api = getApi();
    const leaving = vi.fn().mockRejectedValue(new Error('It does not matter'));

    const open = async (me = ADA_ME) => {
        api.me.mockResolvedValue(me);
        TestBed.configureTestingModule({ providers: [...provideAppTesting(api), { provide: LEAVING, useValue: leaving }] });
        await TestBed.inject(SessionStore).load();
        const fixture = TestBed.createComponent(AccountMenu);
        await fixture.whenStable();
        const element = fixture.nativeElement as HTMLElement;
        element.querySelector('button')!.click();
        await fixture.whenStable();

        return { element, menu: document.querySelector<HTMLElement>('lc-menu')! };
    };

    it('should lead to the account and to the administration', async () => {
        const { menu } = await open({ ...ADA_ME, authUrl: 'https://auth.example.com' });

        expect(menu.textContent).toContain(ADA_ME.name);
        expect(menu.querySelector('a[href="https://auth.example.com"]')).not.toBeNull();
        expect(menu.querySelector('a[href="/admin"]')).not.toBeNull();
    });

    it('should not offer the administration to whoever can not', async () => {
        const { menu } = await open({ ...ADA_ME, permissions: { use: true, configure: false } });

        expect(menu.querySelector('a[href="/admin"]')).toBeNull();
    });

    it('should save the settings as soon as they change, and go back when they can not', async () => {
        const { menu } = await open();
        [...menu.querySelectorAll('button')].find((button) => button.textContent!.includes('Ajustes'))!.click();
        const toggle = () => document.querySelector<HTMLElement>('app-settings-dialog [role=switch]')!;
        await vi.waitFor(() => expect(toggle()).not.toBeNull());

        api.updateMe.mockResolvedValueOnce();
        toggle().click();
        await vi.waitFor(() => expect(TestBed.inject(SessionStore).me()!.removeLocation).toBe(true));
        expect(api.updateMe).toHaveBeenCalledWith({ removeLocation: true });

        api.updateMe.mockRejectedValueOnce({ status: 503 });
        toggle().click();
        await vi.waitFor(() => expect(document.body.textContent).toContain('No se ha podido hacer'));
        expect(TestBed.inject(SessionStore).me()!.removeLocation).toBe(true);
        TestBed.inject(LcDialog).closeAll();
    });

    it('should close the session with a form', async () => {
        const { element, menu } = await open();
        const form = element.querySelector('form')!;
        const submit = vi.spyOn(form, 'submit').mockReturnValue();
        [...menu.querySelectorAll('button')].find((button) => button.textContent!.includes('Cerrar sesión'))!.click();

        // Before, this browser forgets what it had
        expect(submit).not.toHaveBeenCalled();
        await vi.waitFor(() => expect(submit).toHaveBeenCalled());
        expect(leaving).toHaveBeenCalled();
        expect(form.getAttribute('action')).toBe('/auth/logout');
        expect(form.method).toBe('post');
    });

    it('should leave the session of the browser alone in the app', async () => {
        vi.stubGlobal('isTauri', true);
        const { element, menu } = await open();
        const form = element.querySelector('form')!;
        const submit = vi.spyOn(form, 'submit').mockReturnValue();
        [...menu.querySelectorAll('button')].find((button) => button.textContent!.includes('Cerrar sesión'))!.click();

        await vi.waitFor(() => expect(submit).toHaveBeenCalled());
        expect(form.getAttribute('action')).toBe('/auth/logout?app=true');
        vi.unstubAllGlobals();
    });
});
