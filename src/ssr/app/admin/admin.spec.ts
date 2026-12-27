import { DialogRef } from '@angular/cdk/dialog';
import { TestBed } from '@angular/core/testing';

import { LL_DIALOG_DATA, LlDialog } from '@litline/design/dialog';
import { of } from 'rxjs';

import { ADA_ME, getApi } from '@mocks/api.mock';
import { provideAppTesting } from '@mocks/app-testing.mock';

import { Access, Person, Storage } from '@package';
import { SessionStore } from '@common/stores/session.store';

import { Admin } from './admin';
import { BIA } from './bia.token';
import { QuotaDialog } from './components/quota-dialog/quota-dialog';

const person: Person = {
    id: 'bob',
    name: 'Bob',
    quota: null,
    used: 1_000_000,
    files: 1,
    lastSeenAt: '2026-12-25T10:00:00.000Z',
    canShare: true,
    shares: 0,
};
const storage: Storage = {
    limit: 80_000_000_000,
    defaultQuota: 20_000_000_000,
    used: 5_000_000_000,
    stored: 4_000_000_000,
    free: 10_000_000_000,
};
const access: Access = {
    application: 'vitral',
    permissions: [
        { name: 'use', relation: 'app.use', roles: [] },
        {
            name: 'configure',
            relation: 'app.configure',
            roles: [{ name: 'vitral-admin', members: [{ id: 'ada', kind: 'user', name: 'Ada' }] }],
        },
    ],
};

describe('Admin', () => {
    const api = getApi();
    const search = vi.fn();
    const patch = vi.fn();
    const me = vi.fn();

    const render = async () => {
        const bia = { me: { get: me }, admin: { access: { search }, keto: { relationTuples: { patch } } } };
        TestBed.configureTestingModule({
            providers: [...provideAppTesting(api), { provide: BIA, useValue: () => bia }],
        });
        await TestBed.inject(SessionStore).load();
        const fixture = TestBed.createComponent(Admin);
        const element = fixture.nativeElement as HTMLElement;
        const settle = async () => {
            await new Promise((resolve) => setTimeout(resolve));
            await fixture.whenStable();
        };
        await settle();

        return {
            element,
            settle,
            press: async (text: string) => {
                [...element.querySelectorAll('button')]
                    .find((button) => (button.ariaLabel ?? button.textContent!).includes(text))!
                    .click();
                await settle();
            },
        };
    };

    beforeEach(() => {
        api.me.mockResolvedValue(ADA_ME);
        api.admin.people.mockResolvedValue([person]);
        api.admin.storage.mockResolvedValue(storage);
        api.admin.access.mockResolvedValue(access);
        api.admin.setQuota.mockResolvedValue();
        api.admin.setStorage.mockResolvedValue();
        me.mockResolvedValue({ admin: true });
        patch.mockResolvedValue(undefined);
    });

    it('should change the space of someone', async () => {
        const { element, press } = await render();
        expect(element.textContent).toContain('Bob');
        expect(element.textContent).toContain('20 GB');
        const open = vi.spyOn(TestBed.inject(LlDialog), 'open');

        open.mockReturnValue({ closed: of(undefined) } as never);
        await press('Cambiar el espacio de Bob');
        expect(api.admin.setQuota).not.toHaveBeenCalled();

        open.mockReturnValue({ closed: of(null) } as never);
        await press('Cambiar el espacio de Bob');
        expect(api.admin.setQuota).toHaveBeenCalledWith('bob', null);
    });

    it('should change the limits, and warn that the disk is smaller', async () => {
        const { element, press, settle } = await render();
        await press('Espacio');
        expect(element.textContent).toContain('El disco se llenaría');

        const input = element.querySelector<HTMLInputElement>('input[name=limit]')!;
        await settle();
        expect(input.value).toBe('80');
        input.value = '12.5';
        input.dispatchEvent(new Event('input'));
        await settle();
        await press('Guardar');

        expect(api.admin.setStorage).toHaveBeenCalledWith({ limit: 12_500_000_000, defaultQuota: 20_000_000_000 });
    });

    it('should give a permission through Bia, preparing its role the first time', async () => {
        search.mockResolvedValue([{ id: 'eve', name: 'eve@example.com' }]);
        const { element, press, settle } = await render();
        await press('Acceso');
        const input = element.querySelector<HTMLInputElement>('app-person-picker input')!;
        input.focus();
        input.value = ' eve ';
        input.dispatchEvent(new Event('input'));
        await vi.waitFor(() => expect(search).toHaveBeenCalledWith('eve'));
        await settle();
        document.querySelector<HTMLElement>('ll-option')!.click();
        await settle();

        expect(patch).toHaveBeenCalledWith([
            {
                action: 'insert',
                tuple: { namespace: 'Role', object: 'vitral-user', relation: 'members_user', subjectId: 'eve' },
            },
            {
                action: 'insert',
                tuple: {
                    namespace: 'Application',
                    object: 'vitral',
                    relation: 'app.use',
                    subjectSet: { namespace: 'Role', object: 'vitral-user', relation: '' },
                },
            },
        ]);
    });

    it('should take a permission away after asking', async () => {
        const { press } = await render();
        const confirm = vi.spyOn(TestBed.inject(LlDialog), 'confirm').mockReturnValue(of(false));
        await press('Acceso');
        await press('Quitar a Ada');
        expect(patch).not.toHaveBeenCalled();

        confirm.mockReturnValue(of(true));
        await press('Quitar a Ada');
        expect(patch).toHaveBeenCalledWith([
            {
                action: 'delete',
                tuple: { namespace: 'Role', object: 'vitral-admin', relation: 'members_user', subjectId: 'ada' },
            },
        ]);
    });

    it.each([
        ['is not an administrator there', () => me.mockResolvedValue({ admin: false })],
        ['can not reach it', () => me.mockRejectedValue(new TypeError('fetch failed'))],
    ])('should only show the permissions to whoever %s', async (_, prepare) => {
        prepare();
        const { element, press } = await render();
        await press('Acceso');

        expect(element.textContent).toContain('Solo puedes verlo');
        expect(element.textContent).toContain('Ada');
        expect(element.querySelector('app-person-picker')).toBeNull();
        expect(element.querySelector('[aria-label="Quitar a Ada"]')).toBeNull();
    });

    it('should try again when it can not load', async () => {
        api.admin.people.mockRejectedValueOnce(new Error('down'));
        const { element, press } = await render();
        expect(element.textContent).toContain('Algo ha fallado');

        await press('Reintentar');
        expect(element.textContent).toContain('Bob');
    });
});

describe('QuotaDialog', () => {
    it('should close with bytes, or without a limit of its own', async () => {
        const close = vi.fn();
        TestBed.configureTestingModule({
            providers: [
                ...provideAppTesting(),
                { provide: DialogRef, useValue: { close } },
                { provide: LL_DIALOG_DATA, useValue: { person, defaultQuota: 20_000_000_000 } },
            ],
        });
        const fixture = TestBed.createComponent(QuotaDialog);
        await fixture.whenStable();
        const element = fixture.nativeElement as HTMLElement;
        const input = element.querySelector('input')!;
        expect(input.value).toBe('20');

        input.value = '1.5';
        input.dispatchEvent(new Event('input'));
        await fixture.whenStable();
        element.querySelector<HTMLButtonElement>('button[type=submit]')!.click();
        expect(close).toHaveBeenCalledWith(1_500_000_000);

        [...element.querySelectorAll('button')].find((button) => button.textContent!.includes('El de todos'))!.click();
        expect(close).toHaveBeenLastCalledWith(null);
    });
});
