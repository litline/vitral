import { TestBed } from '@angular/core/testing';

import { ADA_ME, getApi } from '@mocks/api.mock';
import { provideAppTesting } from '@mocks/app-testing.mock';
import { INSTALLERS } from '@mocks/installers.mock';

import { LEAVING } from '../../leaving.token';
import { InstallersStore } from '../../stores/installers.store';
import { SessionStore } from '../../stores/session.store';

import { AccountMenu } from './account-menu';

describe('AccountMenu', () => {
    const api = getApi();
    const leaving = vi.fn().mockRejectedValue(new Error('It does not matter'));

    const open = async (me = ADA_ME) => {
        api.me.mockResolvedValue(me);
        TestBed.configureTestingModule({ providers: [...provideAppTesting(api), { provide: LEAVING, useValue: leaving }] });
        await TestBed.inject(SessionStore).load();
        await TestBed.inject(InstallersStore).load();
        const fixture = TestBed.createComponent(AccountMenu);
        await fixture.whenStable();
        const element = fixture.nativeElement as HTMLElement;
        element.querySelector('button')!.click();
        await fixture.whenStable();

        return { element, menu: document.querySelector<HTMLElement>('ll-menu')! };
    };

    it('should lead to the account and to the administration', async () => {
        const { menu } = await open({ ...ADA_ME, authUrl: 'https://auth.example.com' });

        expect(menu.textContent).toContain(ADA_ME.name);
        expect(menu.querySelector('a[href="https://auth.example.com"]')).not.toBeNull();
        expect(menu.querySelector('a[href="/admin"]')).not.toBeNull();
        expect(menu.querySelector('a[href="/settings"]')).not.toBeNull();
    });

    it('should not offer the administration to whoever can not', async () => {
        const { menu } = await open({ ...ADA_ME, permissions: ['use'] });

        expect(menu.querySelector('a[href="/admin"]')).toBeNull();
    });

    it('should offer the administration to whoever only has a part of it', async () => {
        const { menu } = await open({ ...ADA_ME, permissions: ['use', 'links:view'] });

        expect(menu.querySelector('a[href="/admin"]')).not.toBeNull();
    });

    it('should let choose any of the installers, but not inside of the app', async () => {
        const find = (menu: HTMLElement) =>
            [...menu.querySelectorAll('button')].find((button) => button.textContent!.includes('Descargar la aplicación'));
        api.installers.mockResolvedValue(INSTALLERS);
        const { menu } = await open();
        find(menu)!.click();

        const dialog = await vi.waitFor(() => {
            const found = document.querySelector('app-get-app-dialog');
            expect(found).not.toBeNull();

            return found!;
        });
        await vi.waitFor(() =>
            expect([...dialog.querySelectorAll('a')].map(({ href }) => href).sort()).toStrictEqual(
                INSTALLERS.map(({ url }) => url).sort(),
            ),
        );

        TestBed.resetTestingModule();
        vi.stubGlobal('isTauri', true);
        expect(find((await open()).menu)).toBeUndefined();
        vi.unstubAllGlobals();
        api.installers.mockResolvedValue([]);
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
