import { TestBed } from '@angular/core/testing';

import { LlDialog } from '@litline/design/dialog';

import { ADA_ME, getApi } from '@mocks/api.mock';
import { provideAppTesting } from '@mocks/app-testing.mock';
import { getScreen } from '@mocks/screen.mock';

import { Access, AdminLink, Limits, Permission, Person, Storage } from '@package';
import { SessionStore } from '@common/stores/session.store';

import { Admin } from './admin';
import { BIA } from './bia.token';

const NOTHING: Limits = { quota: null, maxFile: null, maxLinks: null };
const person: Person = {
    id: 'bob',
    name: 'Bob',
    email: 'bob@example.com',
    used: 1_000_000,
    files: 12,
    lastSeenAt: '2026-12-25T10:00:00.000Z',
    shares: 2,
    profiles: ['user'],
    own: NOTHING,
    limits: { quota: 20_000_000_000, maxFile: null, maxLinks: null },
};
const storage: Storage = {
    limit: 80_000_000_000,
    defaultQuota: 20_000_000_000,
    maxFile: null,
    maxLinks: null,
    used: 5_000_000_000,
    stored: 4_000_000_000,
    free: 10_000_000_000,
};
const access: Access = {
    application: 'vitral',
    others: [{ subject: 'Role:other', permissions: ['use'] }],
    profiles: [
        { name: 'admin', permissions: ['use', 'configure'], members: [{ id: 'ada', kind: 'user' }], limits: NOTHING },
        {
            name: 'guests',
            title: 'Invitados',
            permissions: ['use'],
            members: [
                { id: 'eve', kind: 'user' },
                { id: 'family', kind: 'group' },
            ],
            limits: { ...NOTHING, quota: 5_000_000_000 },
        },
        {
            name: 'user',
            permissions: ['use', 'uploads:manage', 'sharing:manage'],
            members: [{ id: 'bob', kind: 'user' }],
            limits: NOTHING,
        },
    ],
};
const link: AdminLink = {
    id: 'link',
    title: 'Ariete',
    owner: { id: 'bob', name: 'Bob' },
    files: 2,
    size: 1000,
    createdAt: '2026-12-25T10:00:00.000Z',
    expired: false,
    paused: true,
    hasPassword: true,
    opened: 0,
};

describe('Admin', () => {
    let api: ReturnType<typeof getApi>;
    const bia = {
        members: vi.fn(),
        search: vi.fn(),
        saveMember: vi.fn(),
        saveProfile: vi.fn(),
        deleteProfile: vi.fn(),
    };

    const render = async (permissions: Permission[] = ADA_ME.permissions) => {
        api.me.mockResolvedValue({ ...ADA_ME, permissions });
        TestBed.configureTestingModule({
            providers: [...provideAppTesting(api), { provide: BIA, useValue: () => ({ applications: bia }) }],
        });
        await TestBed.inject(SessionStore).load();
        const fixture = TestBed.createComponent(Admin);
        document.body.append(fixture.nativeElement);
        const screen = getScreen(fixture);
        await screen.settle();
        await screen.settle();

        return screen;
    };
    const check = async (screen: Awaited<ReturnType<typeof render>>, text: string) => {
        screen
            .all('ll-checkbox')
            .find((box) => box.textContent!.includes(text))!
            .querySelector('input')!
            .click();
        await screen.settle();
    };
    const write = async (screen: Awaited<ReturnType<typeof render>>, name: string, value: string) => {
        const input = document.querySelector<HTMLInputElement>(`input[name=${name}]`)!;
        input.value = value;
        input.dispatchEvent(new Event('input'));
        await screen.settle();
    };
    const biaError = (status: number) => Object.assign(new Error(), { name: 'BiaApiError', status });

    beforeEach(() => {
        api = getApi();
        api.admin.people.mockResolvedValue([person]);
        api.admin.storage.mockResolvedValue(storage);
        api.admin.access.mockResolvedValue(access);
        api.admin.refreshAccess.mockResolvedValue(access);
        api.admin.links.mockResolvedValue([link]);
        api.admin.permissions.mockResolvedValue(['use', 'uploads:manage', 'sharing:manage']);
        [
            api.admin.setLimits,
            api.admin.setStorage,
            api.admin.updateProfile,
            api.admin.closeLink,
            api.admin.closeLinksOf,
        ].forEach((call) => call.mockResolvedValue());
        Object.values(bia).forEach((call) => call.mockReset().mockResolvedValue(undefined));
        bia.members.mockResolvedValue([{ id: 'eve', name: 'Eve', profiles: ['guests'] }]);
    });
    afterEach(() => {
        TestBed.inject(LlDialog).closeAll();
        document.body.replaceChildren();
    });

    it('should tell another application from the people, and leave its profiles to Bia', async () => {
        const [admin, guests, user] = access.profiles;
        const { email: _, ...rest } = person;
        const members = [...user.members, ...['surco', 'cine'].map((id) => ({ id, kind: 'application' as const }))];
        api.admin.people.mockResolvedValue([person, { ...rest, id: 'owner', name: 'surco', application: 'surco' }]);
        api.admin.access.mockResolvedValue({ ...access, profiles: [admin, guests, { ...user, members }] });
        const screen = await render();
        const rows = screen.all('tr[ll-row]');
        const applications = rows.filter((row) => row.textContent!.includes('Aplicación'));

        // The one that has not entered yet, too, and none of them twice
        expect(rows.filter((row) => row.textContent!.includes('surco'))).toHaveLength(1);
        expect(applications).toHaveLength(2);
        expect(applications[1].textContent).toContain('cine');

        applications[0].click();
        await screen.settle();
        const dialog = document.querySelector('app-person-dialog')!;
        expect(dialog.textContent).toContain('cuenta de servicio surco');
        const boxes = [...dialog.querySelectorAll<HTMLInputElement>('ll-checkbox input')];
        expect(boxes.length).toBeGreaterThan(0);
        expect(boxes.every((box) => box.disabled)).toBe(true);
    });

    it('should only have the parts that were given', async () => {
        const tabs = (screen: Awaited<ReturnType<typeof render>>) =>
            screen.all('[role=tab]').map((tab) => tab.textContent!.trim());
        const screen = await render(['use', 'links:view']);

        expect(tabs(screen)).toStrictEqual(['Enlaces']);
        expect(screen.text()).toContain('En pausa');
        expect(screen.all('app-links button')).toHaveLength(0);
        expect(api.admin.people).not.toHaveBeenCalled();
        expect(bia.members).not.toHaveBeenCalled();
    });

    it('should say that there is nothing for whoever manages nothing', async () => {
        const screen = await render(['use']);

        expect(screen.text()).toContain('no administra nada');
    });

    it('should show who has entered and who could, with its profiles', async () => {
        const screen = await render();

        expect(screen.text()).toMatch(/Bob.*Usuario.*1 MB de 20 GB/);
        expect(screen.text()).toMatch(/Eve.*Invitados.*Aún no ha entrado/);
    });

    it('should change the profiles of someone through Bia, and tell Vitral', async () => {
        const screen = await render();
        await screen.press('Abrir la ficha de Bob');
        expect(screen.text()).toMatch(/Con esto puede.*Subir ficheros.*Compartir con enlaces/);
        expect(screen.button('Guardar').disabled).toBe(true);

        await check(screen, 'Usuario');
        expect(screen.text()).toContain('No puede entrar en Vitral');
        await check(screen, 'Invitados');
        expect(screen.text()).toContain('Sus enlaces dejarán de abrirse');
        expect(screen.text()).toContain('Vacío: 5 GB');
        await screen.press('Guardar');

        expect(bia.saveMember).toHaveBeenCalledExactlyOnceWith('vitral', 'bob', { profiles: ['guests'] });
        expect(api.admin.refreshAccess).toHaveBeenCalledOnce();
        expect(api.admin.setLimits).not.toHaveBeenCalled();
        expect(document.querySelector('app-person-dialog')).toBeNull();
    });

    it.each([
        [403, 'hay permisos que tú no tienes'],
        [409, 'No puedes quitarte a ti'],
        [401, 'Tu sesión de Bia ha terminado'],
        [500, 'Bia no responde'],
    ])('should explain a %i of Bia, without closing the card', async (status, text) => {
        bia.saveMember.mockRejectedValue(biaError(status));
        const screen = await render();
        await screen.press('Abrir la ficha de Bob');
        await check(screen, 'Invitados');
        await screen.press('Guardar');

        expect(screen.text()).toContain(text);
        expect(document.querySelector('app-person-dialog')).not.toBeNull();
        expect(api.admin.refreshAccess).not.toHaveBeenCalled();
    });

    it('should say in the app that the session of Bia is in the browser', async () => {
        vi.stubGlobal('isTauri', true);
        bia.saveMember.mockRejectedValue(biaError(401));
        const screen = await render();
        await screen.press('Abrir la ficha de Bob');
        await check(screen, 'Invitados');
        await screen.press('Guardar');

        expect(screen.text()).toContain('abre Vitral en tu navegador');
        vi.unstubAllGlobals();
    });

    it('should not let give what it does not have', async () => {
        const screen = await render(['use', 'members', 'people:view', 'uploads:manage', 'sharing:manage']);
        await screen.press('Abrir la ficha de Bob');
        const disabled = (text: string) =>
            screen
                .all('ll-checkbox')
                .find((box) => box.textContent!.includes(text))!
                .querySelector('input')!.disabled;

        expect(disabled('Administración')).toBe(true);
        expect(disabled('Usuario')).toBe(false);
        expect(document.querySelector<HTMLInputElement>('input[name=quota]')!.disabled).toBe(true);
    });

    it('should say that something was given without a profile', async () => {
        api.admin.permissions.mockResolvedValue(['use', 'claims:view']);
        const screen = await render();
        await screen.press('Abrir la ficha de Bob');

        expect(screen.text()).toContain('permisos que no vienen de un perfil');
    });

    it('should give someone limits of its own, or take them away', async () => {
        const screen = await render();
        await screen.press('Abrir la ficha de Bob');
        await write(screen, 'quota', '-1');
        expect(screen.button('Guardar').disabled).toBe(true);
        await write(screen, 'quota', '2.5');
        await write(screen, 'maxLinks', '3');
        await write(screen, 'maxFile', '');
        await screen.press('Guardar');

        expect(api.admin.setLimits).toHaveBeenCalledExactlyOnceWith('bob', {
            quota: 2_500_000_000,
            maxFile: null,
            maxLinks: 3,
        });
        expect(bia.saveMember).not.toHaveBeenCalled();
    });

    it('should give access to whoever has never entered', async () => {
        bia.search.mockResolvedValue([{ id: 'dan', name: 'dan@example.com' }]);
        const screen = await render();
        const input = document.querySelector<HTMLInputElement>('app-person-picker input')!;
        input.focus();
        input.value = ' dan ';
        input.dispatchEvent(new Event('input'));
        await vi.waitFor(() => expect(bia.search).toHaveBeenCalledWith('vitral', 'dan'));
        await screen.settle();
        document.querySelector<HTMLElement>('ll-option')!.click();
        await screen.settle();

        expect(screen.text()).toContain('Cuando lo haga podrás ponerle límites');
        expect(document.querySelector('app-limits-fields')).toBeNull();
        await check(screen, 'Usuario');
        await screen.press('Guardar');
        expect(bia.saveMember).toHaveBeenCalledExactlyOnceWith('vitral', 'dan', { profiles: ['user'] });
    });

    it('should let look when Bia does not answer', async () => {
        bia.members.mockRejectedValue(new TypeError('fetch failed'));
        const screen = await render();

        expect(screen.text()).toContain('Bia no responde');
        expect(screen.text()).toContain('Bob');
        expect(document.querySelector('app-person-picker')).toBeNull();
    });

    it('should show what each profile gives', async () => {
        const screen = await render();
        await screen.press('Perfiles');
        const row = (name: string) =>
            screen
                .all('.profiles__table tr')
                .find((one) => one.firstElementChild!.textContent!.includes(name))!
                .textContent!.replace(/\s+/g, ' ')
                .trim();

        expect(row('Reclamaciones')).toBe('Reclamaciones Gestionar –No–No');
        expect(row('Subir')).toBe('Subir ficheroscheck–Nocheck');
        expect(row('Espacio de todos')).toBe('Espacio de todos Gestionar –No–No');
        expect(screen.text()).toContain('no vienen de un perfil: Role:other');
    });

    it('should create a profile, with a name made from its title', async () => {
        const screen = await render();
        await screen.press('Perfiles');
        await screen.press('Nuevo perfil');
        await screen.write('Nombre', ' Invitádos  VIP ');
        const group = screen.all('ll-button-toggle-group[aria-label="Enlaces de todos"] button');
        group.find((button) => button.textContent!.includes('Ver'))!.click();
        await write(screen, 'maxLinks', '4');
        await screen.press('Guardar');

        expect(bia.saveProfile).toHaveBeenCalledExactlyOnceWith('vitral', 'invitados-vip', {
            permissions: ['use'],
            levels: {
                uploads: 'none',
                sharing: 'none',
                people: 'none',
                storage: 'none',
                links: 'view',
                claims: 'none',
                activity: 'none',
            },
        });
        expect(api.admin.updateProfile).toHaveBeenCalledExactlyOnceWith('invitados-vip', {
            title: 'Invitádos  VIP',
            limits: { ...NOTHING, maxLinks: 4 },
        });
        expect(api.admin.refreshAccess).toHaveBeenCalledOnce();
    });

    it('should change only what a profile gives, and not touch the rest', async () => {
        const screen = await render();
        await screen.press('Perfiles');
        await screen.press('Cambiar el perfil Usuario');
        document.querySelector<HTMLElement>('[role=switch][aria-label="Compartir con enlaces"]')?.click();
        await screen.settle();
        await screen.press('Guardar');

        expect(bia.saveProfile).toHaveBeenCalledOnce();
        expect(bia.saveProfile.mock.calls[0][1]).toBe('user');
        expect(api.admin.updateProfile).not.toHaveBeenCalled();
    });

    it('should delete a profile after asking', async () => {
        const screen = await render();
        await screen.press('Perfiles');
        await screen.press('Cambiar el perfil Invitados');
        await screen.press('Borrar');
        expect(screen.text()).toContain('Lo tienen ahora: 2');
        await screen.press('Borrar');

        expect(bia.deleteProfile).toHaveBeenCalledExactlyOnceWith('vitral', 'guests');
    });

    it('should change the limits of everybody, and warn that the disk is smaller', async () => {
        const screen = await render();
        await screen.press('Espacio');
        expect(screen.text()).toContain('El disco se llenaría');

        await write(screen, 'limit', '12.5');
        await write(screen, 'maxFile', '2');
        await screen.press('Guardar');

        expect(api.admin.setStorage).toHaveBeenCalledWith({
            limit: 12_500_000_000,
            defaultQuota: 20_000_000_000,
            maxFile: 2_000_000_000,
            maxLinks: null,
        });
    });

    it('should close a link of someone, also without a reason', async () => {
        const screen = await render();
        await screen.press('Enlaces');
        await screen.press('Cerrar el enlace Ariete');
        expect(screen.text()).toContain('«Ariete», de Bob, dejará de abrirse para siempre');
        await screen.press('Cancelar');
        expect(api.admin.closeLink).not.toHaveBeenCalled();

        await screen.press('Cerrar el enlace Ariete');
        api.admin.links.mockResolvedValue([]);
        document.querySelector<HTMLElement>('app-reason-dialog button[type=submit]')!.click();
        await screen.settle();
        expect(api.admin.closeLink).toHaveBeenCalledExactlyOnceWith('link', '');
        expect(screen.text()).toContain('Nadie está compartiendo nada');
    });

    it('should close every link of someone from its card', async () => {
        const screen = await render();
        await screen.press('Abrir la ficha de Bob');
        await screen.press('Cerrar todos sus enlaces');
        await screen.write('Motivo', 'Demasiados');
        document.querySelector<HTMLElement>('app-reason-dialog button[type=submit]')!.click();
        await screen.settle();

        expect(api.admin.closeLinksOf).toHaveBeenCalledExactlyOnceWith('bob', 'Demasiados');
    });

    it('should tell what has changed, by pages', async () => {
        api.admin.activity.mockResolvedValueOnce({
            items: [
                {
                    id: 9,
                    at: '2026-12-25T10:00:00.000Z',
                    action: 'member.update',
                    actor: { id: 'ada', name: 'Ada' },
                    target: { id: 'eve' },
                    details: { added: ['user'], removed: ['guests'] },
                },
                {
                    id: 8,
                    at: '2026-12-25T09:00:00.000Z',
                    action: 'profile.update',
                    details: { profile: 'user', added: ['links:view'], removed: [] },
                },
            ],
            next: 8,
        });
        api.admin.activity.mockResolvedValueOnce({
            items: [
                {
                    id: 7,
                    at: '2026-12-24T09:00:00.000Z',
                    action: 'person.limits',
                    actor: { id: 'ada', name: 'Ada' },
                    target: { id: 'bob', name: 'Bob' },
                    details: { quota: 5_000_000_000, maxFile: null, maxLinks: 0 },
                },
            ],
        });
        const screen = await render();
        expect(api.admin.activity).not.toHaveBeenCalled();
        await screen.press('Actividad');
        await screen.settle();

        expect(screen.text()).toMatch(/Ada cambió los perfiles de Eve ?\+ Usuario · − Invitados/);
        expect(screen.text()).toMatch(/Alguien, fuera de Vitral, cambió lo que da el perfil Usuario ?\+ ver enlaces/);
        await screen.press('Ver más');
        expect(api.admin.activity).toHaveBeenLastCalledWith(8);
        expect(screen.text()).toContain('Espacio: 5 GB · Fichero más grande: sin poner · Enlaces abiertos: 0');
        expect(screen.all('app-activities h2')).toHaveLength(2);
    });
});
