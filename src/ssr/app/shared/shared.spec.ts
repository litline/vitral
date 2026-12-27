import { TestBed } from '@angular/core/testing';
import { ActivatedRoute } from '@angular/router';
import { BehaviorSubject } from 'rxjs';

import { LlDialog } from '@litline/design/dialog';

import { getApi } from '@mocks/api.mock';
import { provideAppTesting } from '@mocks/app-testing.mock';
import { getScreen } from '@mocks/screen.mock';

import { Shared } from '@package';

import { TransfersStore } from '../transfers/transfers.store';

import { ClaimPage } from './claim-page';
import { SharedPage } from './shared';
import { SharedStore } from './shared.store';

const file = (id: string, more: object = {}) => ({
    id,
    name: `${id}.mp3`,
    size: 100,
    type: 'audio/mpeg',
    path: [],
    ...more,
});
const shared = (more: Partial<Shared> = {}): Shared => ({
    title: 'Ariete',
    expiresAt: '2027-01-26T10:00:00.000Z',
    files: [file('b', { path: ['Directos'] }), file('a')],
    pass: 'pass',
    stunUrls: ['stun:example.com'],
    ...more,
});

describe('Shared', () => {
    let api: ReturnType<typeof getApi>;
    let fragment: BehaviorSubject<string | null>;

    const open = async (component: typeof ClaimPage | typeof SharedPage = SharedPage, key: string | null = 'key') => {
        fragment = new BehaviorSubject(key);
        TestBed.configureTestingModule({
            providers: [...provideAppTesting(api), { provide: ActivatedRoute, useValue: { fragment } }],
        });
        const fixture = TestBed.createComponent<ClaimPage | SharedPage>(component);
        fixture.componentRef.setInput('id', 'link');
        document.body.append(fixture.nativeElement);
        const screen = getScreen(fixture);
        await screen.settle();
        await screen.settle();

        return { ...screen, get: <T>(token: new () => T) => fixture.debugElement.injector.get(token) };
    };

    beforeEach(() => {
        api = getApi();
        api.shared.open.mockResolvedValue(shared());
    });
    afterEach(() => {
        TestBed.inject(LlDialog).closeAll();
        document.body.replaceChildren();
    });

    it('should show what is in the link, each folder apart, and not ask who it is', async () => {
        const screen = await open();

        expect(api.shared.open).toHaveBeenCalledExactlyOnceWith('link', {
            secret: 'key',
            password: undefined,
            pass: undefined,
        });
        expect(api.me).not.toHaveBeenCalled();
        expect(screen.all('h1')[0].textContent).toBe('Ariete');
        expect(screen.text()).toMatch(/2 ficheros · 200 B · hasta el 26 de enero de 2027/);
        expect(screen.all('.shared__name, h2').map(({ textContent }) => textContent!.trim())).toStrictEqual([
            'a.mp3',
            expect.stringContaining('Directos'),
            'b.mp3',
        ]);
        expect(document.title).toBe('Ariete · Vitral');
    });

    it('should not ask without the key, and open another link when it changes', async () => {
        const screen = await open(SharedPage, null);
        expect(screen.text()).toContain('ya no está disponible');
        expect(api.shared.open).not.toHaveBeenCalled();

        fragment.next('other');
        await screen.settle();
        expect(api.shared.open).toHaveBeenCalledWith('link', {
            secret: 'other',
            password: undefined,
            pass: undefined,
        });
        expect(screen.text()).toContain('Ariete');
    });

    it.each([
        [{ status: 404 }, 'ya no está disponible'],
        [{ status: 503 }, 'Vitral no responde'],
    ])('should say what happens with %j', async (error, text) => {
        api.shared.open.mockRejectedValue(error);

        expect((await open()).text()).toContain(text);
    });

    it('should ask for the password', async () => {
        api.shared.open.mockRejectedValueOnce({ status: 403, code: 'PASSWORD_NEEDED' });
        api.shared.open.mockRejectedValueOnce({ status: 403, code: 'PASSWORD_WRONG' });
        api.shared.open.mockRejectedValueOnce({ status: 429, code: 'TOO_MANY_ATTEMPTS' });
        const screen = await open();
        expect(screen.text()).toContain('tiene contraseña');

        await screen.write('Contraseña', 'open sesame');
        await screen.press('Abrir');
        expect(screen.text()).toContain('Esa no es la contraseña');
        await screen.press('Abrir');
        expect(screen.text()).toContain('Demasiados intentos');
        await screen.press('Abrir');
        expect(api.shared.open).toHaveBeenLastCalledWith('link', {
            secret: 'key',
            password: 'open sesame',
            pass: undefined,
        });
        expect(screen.all('h1')[0].textContent).toBe('Ariete');
    });

    it('should download with the permission of the link, and not with the ones of an account', async () => {
        const { get, press } = await open();
        const download = vi.spyOn(get(TransfersStore), 'download').mockReturnValue(true);
        expect(get(TransfersStore)).not.toBe(TestBed.inject(TransfersStore));
        await press('Descargar a.mp3');

        expect(download).toHaveBeenCalledWith(expect.objectContaining({ id: 'a', size: 100 }));
    });

    describe('everything in a ZIP', () => {
        const permissions = { partSize: 1000, expiresAt: '' };

        it('should ask for all of them, in the order they are seen', async () => {
            const { get, press } = await open();
            const zip = vi.spyOn(get(TransfersStore), 'downloadZip').mockReturnValue(true);
            await press('Descargar todo en un ZIP');
            const [name, files, look] = zip.mock.lastCall as Parameters<TransfersStore['downloadZip']>;
            expect(name).toBe('Ariete.zip');
            expect(files.map(({ id }) => id)).toStrictEqual(['a', 'b']);

            api.shared.open.mockResolvedValue(shared({ files: [file('b')] }));
            await expect(look()).resolves.toMatchObject([{ id: 'b' }]);
            api.shared.downloads.mockResolvedValue({ ...permissions, tokens: ['token'] });
            await expect(get(SharedStore).downloads(['b'])).resolves.toMatchObject({ tokens: ['token'] });
            expect(api.shared.downloads).toHaveBeenCalledWith('link', { pass: 'pass', fileIds: ['b'] });
        });

        it('should not be offered for only one file', async () => {
            api.shared.open.mockResolvedValue(shared({ files: [file('a')] }));

            expect((await open()).text()).not.toContain('ZIP');
        });

        it('should say that a file is missing, and start another one without it', async () => {
            const screen = await open();
            api.shared.downloads.mockRejectedValue({ status: 404, code: 'NOT_FOUND' });
            await screen.press('Descargar todo en un ZIP');
            await vi.waitFor(async () => {
                await screen.settle();
                expect(screen.text()).toContain('un ZIP incompleto no se entrega');
            });

            api.shared.open.mockResolvedValue(shared({ files: [file('c'), file('d')] }));
            await screen.press('Empezar otro');
            await vi.waitFor(() =>
                expect(api.shared.downloads).toHaveBeenLastCalledWith('link', { pass: 'pass', fileIds: ['c', 'd'] }),
            );
            await screen.settle();
            await screen.press('Cancelar');
        });
    });

    it('should open the link again when the pass is old, once for all of them', async () => {
        const { get } = await open();
        const store = get(SharedStore);
        const grant = { partSize: 10, token: 'token', expiresAt: '' };
        api.shared.open.mockResolvedValue(shared({ pass: 'new' }));
        api.shared.download.mockImplementation(async (_id, _file, pass) => {
            if (pass !== 'new') {
                throw { status: 404 };
            }

            return grant;
        });

        const [first] = await Promise.all([store.download('a'), store.download('b')]);
        expect(first).toStrictEqual({ ...grant, file: expect.objectContaining({ id: 'a', name: 'a.mp3' }) });
        expect(api.shared.open).toHaveBeenCalledTimes(2);
        // It is the same visit
        expect(api.shared.open).toHaveBeenLastCalledWith('link', expect.objectContaining({ pass: 'pass' }));

        api.shared.connect.mockResolvedValue({ sdp: 'answer' });
        await expect(store.connect('offer')).resolves.toBe('answer');
        await expect(store.stunUrls()).resolves.toStrictEqual(['stun:example.com']);
    });

    it('should say that the link was closed meanwhile', async () => {
        const screen = await open();
        api.shared.open.mockRejectedValue({ status: 404 });
        api.shared.connect.mockRejectedValue({ status: 404 });

        await expect(screen.get(SharedStore).connect('offer')).rejects.toMatchObject({ status: 404 });
        await screen.settle();
        expect(screen.text()).toContain('ya no está disponible');
    });

    describe('claims', () => {
        const fill = async (screen: Awaited<ReturnType<typeof open>>) => {
            await screen.press('Reclamar derechos de autor');
            await screen.write('Tu nombre', 'Eve');
            await screen.write('Tu correo', 'eve@example.com');
            await screen.write('Qué obra es', 'Song');
            await screen.write('Por qué es tuya', 'It is mine');
            expect(screen.button('Enviar').disabled).toBe(true);
            screen.all('ll-checkbox input')[0].click();
            await screen.settle();
            await screen.press('Enviar');
        };

        it('should send it, and give the address where the answer will be', async () => {
            api.shared.claim.mockResolvedValue({ url: 'https://vitral.test/claims/1#key' });
            const screen = await open();
            await fill(screen);

            expect(api.shared.claim).toHaveBeenCalledWith('link', {
                secret: 'key',
                reason: 'copyright',
                name: 'Eve',
                email: 'eve@example.com',
                work: 'Song',
                text: 'It is mine',
                truthful: true,
            });
            expect(screen.field('Tu dirección privada').value).toBe('https://vitral.test/claims/1#key');
        });

        it('should say when there are too many', async () => {
            api.shared.claim.mockRejectedValue({ status: 429 });
            const screen = await open();
            await fill(screen);

            expect(screen.text()).toContain('demasiadas reclamaciones');
        });

        it('should show the answer to whoever has the address', async () => {
            api.shared.claimStatus.mockResolvedValue({
                state: 'rejected',
                createdAt: '2026-12-25T10:00:00.000Z',
                decidedAt: '2026-12-26T10:00:00.000Z',
                answer: 'It is not yours',
            });
            const screen = await open(ClaimPage);

            expect(api.shared.claimStatus).toHaveBeenCalledWith('link', 'key');
            expect(screen.text()).toMatch(/se ha rechazado.*It is not yours.*25 de diciembre.*26 de diciembre/);
        });

        it('should say that there is none', async () => {
            api.shared.claimStatus.mockRejectedValue({ status: 404 });

            expect((await open(ClaimPage)).text()).toContain('No hay ninguna reclamación');
        });
    });
});
