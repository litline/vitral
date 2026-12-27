import { Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { LlDialog } from '@litline/design/dialog';

import { ADA_ME, getApi } from '@mocks/api.mock';
import { provideAppTesting } from '@mocks/app-testing.mock';
import { getFile, PHOTOS } from '@mocks/library.mock';
import { getScreen } from '@mocks/screen.mock';

import { Share } from '@package';
import { SessionStore } from '@common/stores/session.store';

import { IShareDialogData, ShareDialog } from './components/share-dialog/share-dialog';
import { Shares } from './shares';
import { SharesStore } from './shares.store';

const DAY = 24 * 60 * 60_000;
const getShare = (id: string, more: Partial<Share> = {}): Share => ({
    id,
    title: id,
    note: '',
    url: `https://vitral.test/s/${id}#key`,
    createdAt: '2026-12-25T10:00:00.000Z',
    expired: false,
    hasPassword: false,
    files: 5,
    size: 1000,
    opened: 0,
    ...more,
});

describe('Sharing', () => {
    let api: ReturnType<typeof getApi>;

    const render = async (component: Type<unknown>) => {
        TestBed.configureTestingModule({ providers: provideAppTesting(api) });
        await TestBed.inject(SessionStore).load();
        await TestBed.inject(SharesStore).load();
        const fixture = TestBed.createComponent(component);
        document.body.append(fixture.nativeElement);
        const screen = getScreen(fixture);
        await screen.settle();

        return screen;
    };
    const open = async (data: IShareDialogData) => {
        const screen = await render(Shares);
        TestBed.inject(LlDialog).open(ShareDialog, { data });
        await screen.settle();
        await screen.settle();

        return screen;
    };
    const tick = async (screen: Awaited<ReturnType<typeof render>>, text: string) => {
        screen
            .all('ll-checkbox')
            .find(({ textContent }) => textContent!.includes(text))!
            .querySelector('input')!
            .click();
        await screen.settle();
    };

    beforeEach(() => {
        api = getApi();
        api.me.mockResolvedValue(ADA_ME);
        api.shares.check.mockResolvedValue({ files: 5, size: 1000, located: [], blocked: 0 });
        api.shares.create.mockResolvedValue(getShare('new'));
        [api.shares.update, api.shares.close, api.shares.updateFiles, api.files.removeLocation].forEach((call) =>
            call.mockResolvedValue(),
        );
    });
    afterEach(() => {
        TestBed.inject(LlDialog).closeAll();
        document.body.replaceChildren();
    });

    describe('creating a link', () => {
        it('should say what is shared, and end with the address', async () => {
            const screen = await open({ folder: PHOTOS });
            expect(api.shares.check).toHaveBeenCalledWith({ folderId: 'photos' });
            expect(screen.text()).toContain('5 ficheros');
            expect(screen.field('Título').value).toBe('Fotos');

            await screen.write('Nota para ti', 'para Ana');
            await screen.press('Crear enlace');
            const [body] = api.shares.create.mock.lastCall!;
            expect(body).toStrictEqual({
                folderId: 'photos',
                title: 'Fotos',
                note: 'para Ana',
                password: null,
                expiresAt: expect.any(String),
            });
            expect(Date.parse(body.expiresAt!) - Date.now()).toBeGreaterThan(29.9 * DAY);
            expect(screen.field('Enlace').value).toBe('https://vitral.test/s/new#key');
            expect(TestBed.inject(SharesStore).shares()).toHaveLength(1);
        });

        it('should ask for a password only if it is wanted', async () => {
            const screen = await open({ files: [getFile('a')] });
            expect(screen.field('Título').value).toBe('a.pdf');
            await tick(screen, 'contraseña');
            expect(screen.button('Crear enlace').disabled).toBe(true);
            await screen.write('Contraseña', 'open sesame');
            await screen.press('Crear enlace');

            expect(api.shares.create).toHaveBeenCalledWith(
                expect.objectContaining({ fileIds: ['a'], password: 'open sesame' }),
            );
        });

        it('should remove the location before the link exists, and not create it if it could not', async () => {
            api.shares.check.mockResolvedValue({ files: 2, size: 1000, located: ['a', 'b'], blocked: 1 });
            api.files.removeLocation.mockRejectedValueOnce(new Error('down'));
            const screen = await open({ files: [getFile('a'), getFile('b')] });
            expect(screen.text()).toContain('no entrarán: 1');
            await tick(screen, 'ubicación');
            await screen.press('Crear enlace');
            expect(screen.text()).toContain('No se ha podido hacer');
            expect(api.shares.create).not.toHaveBeenCalled();

            await screen.press('Crear enlace');
            expect(api.shares.create).toHaveBeenCalledOnce();
        });

        it('should explain why there is nothing to share', async () => {
            api.shares.check.mockResolvedValue({ files: 0, size: 0, located: [], blocked: 0 });
            const screen = await open({ folder: PHOTOS });

            expect(screen.button('Crear enlace').disabled).toBe(true);
        });

        it('should say what the API refuses', async () => {
            api.shares.create.mockRejectedValue({ code: 'TOO_MANY_LINKS' });
            const screen = await open({ folder: PHOTOS });
            await screen.press('Crear enlace');

            expect(screen.text()).toContain('Ya tienes tantos enlaces abiertos');
        });
    });

    describe('changing a link', () => {
        it('should only change what was changed', async () => {
            const screen = await open({
                share: getShare('a', { hasPassword: true, expiresAt: '2027-01-26T10:00:00Z' }),
            });
            expect(api.shares.check).not.toHaveBeenCalled();
            await screen.write('Título', 'Otro');
            await screen.press('Guardar');

            expect(api.shares.update).toHaveBeenCalledWith('a', { title: 'Otro', note: '' });
        });

        it('should take the password away', async () => {
            const screen = await open({ share: getShare('a', { hasPassword: true }) });
            await tick(screen, 'contraseña');
            await screen.press('Guardar');

            expect(api.shares.update).toHaveBeenCalledWith('a', { title: 'a', note: '', password: null });
        });
    });

    describe('the list', () => {
        it('should say how each one is', async () => {
            api.shares.list.mockResolvedValue([
                getShare('soon', { expiresAt: new Date(Date.now() + 1.5 * DAY).toISOString(), hasPassword: true }),
                getShare('old', { expired: true }),
                getShare('claimed', { closed: { by: 'claim', reason: 'Es suya' } }),
                getShare('always'),
                getShare('nothing', { files: 0 }),
            ]);
            const screen = await render(Shares);
            const rows = screen.all('tr[ll-row]').map((row) => row.textContent!.replace(/\s+/g, ' '));

            expect(rows[0]).toContain('dentro de 1 día');
            expect(rows[1]).toContain('Caducado');
            expect(rows[2]).toMatch(/Motivo: Es suya.*Cerrado por una reclamación/);
            expect(rows[3]).toContain('No caduca');
            expect(rows[4]).toContain('no se abre');
            // Only what still opens can be copied
            expect(screen.all('button[llCopyButton], .ll-copy-button').length).toBeLessThanOrEqual(3);
        });

        it('should ask before revoking, and not before forgetting', async () => {
            api.shares.list.mockResolvedValue([getShare('a'), getShare('b', { closed: { by: 'admin' } })]);
            const screen = await render(Shares);
            await screen.press('Quitar b de la lista');
            expect(api.shares.close).toHaveBeenCalledExactlyOnceWith('b');

            await screen.press('Más sobre a');
            await screen.press('Revocar');
            expect(screen.text()).toContain('unos 5 minutos');
            await screen.press('Revocar');
            expect(api.shares.close).toHaveBeenLastCalledWith('a');
        });

        it('should take files out of a link', async () => {
            api.shares.list.mockResolvedValue([getShare('a')]);
            const file = { size: 1, type: '', path: [] };
            api.shares.files.mockResolvedValue([
                { ...file, id: '10', name: '10.mp3' },
                { ...file, id: '2', name: '2.mp3', path: ['Directos'] },
            ]);
            const screen = await render(Shares);
            await screen.press('Más sobre a');
            await screen.press('Ver qué tiene');
            await screen.settle();
            expect(screen.button('Quitar del enlace').disabled).toBe(true);
            await tick(screen, '2.mp3');
            await screen.press('Quitar del enlace');

            expect(api.shares.updateFiles).toHaveBeenCalledWith('a', { remove: ['2'] });
        });

        it('should say how many times each one was opened', async () => {
            const openedAt = new Date(Date.now() - 2 * DAY).toISOString();
            api.shares.list.mockResolvedValue([getShare('a', { opened: 12, openedAt }), getShare('b')]);
            const screen = await render(Shares);
            const rows = screen.all('tr[ll-row]').map((row) => row.textContent!.replace(/\s+/g, ' '));

            expect(rows[0]).toContain('12 · anteayer');
            expect(rows[1]).toContain('Todavía no');
        });

        describe('what changed in the folder', () => {
            const one = (id: string) => ({ id, name: `${id}.mp3`, size: 1, type: '', path: [] });
            const review = async () => {
                api.shares.list.mockResolvedValue([
                    getShare('a', { changes: { arrived: 2, left: 1 } }),
                    getShare('b'),
                ]);
                const screen = await render(Shares);
                expect(screen.text()).toContain('Nuevos: 2');
                expect(screen.text()).toContain('Fuera de la carpeta: 1');
                await screen.press('Revisar qué ha cambiado en la carpeta de a');
                await screen.settle();

                return screen;
            };

            beforeEach(() => {
                api.shares.changes.mockResolvedValueOnce({
                    arrived: [one('new'), one('other')],
                    left: [one('old')],
                    located: ['new'],
                });
            });

            it('should add only what is chosen, without its location', async () => {
                api.shares.changes.mockResolvedValue({ arrived: [], left: [], located: [] });
                const screen = await review();
                expect(screen.button('Añadir al enlace').disabled).toBe(true);
                expect(screen.text()).not.toContain('ubicación');
                await tick(screen, 'new.mp3');
                expect(screen.text()).toContain('Quitar antes la ubicación');
                await screen.press('Añadir al enlace (1)');
                await screen.settle();

                expect(api.files.removeLocation).toHaveBeenCalledExactlyOnceWith('new');
                expect(api.shares.updateFiles).toHaveBeenCalledExactlyOnceWith('a', { add: ['new'] });
                // Nothing else to decide
                expect(screen.all('ll-dialog-content')).toHaveLength(0);
            });

            it('should add nothing if the location could not be removed', async () => {
                api.files.removeLocation.mockRejectedValue(new Error('down'));
                api.shares.changes.mockResolvedValue({ arrived: [one('new')], left: [], located: ['new'] });
                const screen = await review();
                await tick(screen, 'Todos');
                await screen.press('Añadir al enlace (2)');
                await screen.settle();

                expect(api.shares.updateFiles).not.toHaveBeenCalled();
                expect(screen.text()).toContain('No se ha podido hacer');
            });

            it.each([
                ['No volver a ofrecer', 'other.mp3', { remove: ['other'] }],
                ['Quitar del enlace', 'old.mp3', { remove: ['old'] }],
                ['Dejar en el enlace', 'old.mp3', { keep: ['old'] }],
            ])('should do it: %s', async (button, file, body) => {
                api.shares.changes.mockResolvedValue({ arrived: [one('new')], left: [], located: [] });
                const screen = await review();
                await tick(screen, file);
                await screen.press(button);
                await screen.settle();

                expect(api.shares.updateFiles).toHaveBeenCalledExactlyOnceWith('a', body);
                expect(screen.text()).toContain('new.mp3');
                expect(screen.text()).not.toContain('old.mp3');
            });
        });

        it('should say when there is nothing, and when sharing is not allowed', async () => {
            api.me.mockResolvedValue({ ...ADA_ME, permissions: ['use'] });
            const screen = await render(Shares);

            expect(screen.text()).toContain('No compartes nada');
            expect(screen.text()).toContain('Tu cuenta no puede compartir ahora');
        });
    });
});
