import { TestBed } from '@angular/core/testing';

import { LlDialog } from '@litline/design/dialog';

import { ADA_ME, getApi } from '@mocks/api.mock';
import { provideAppTesting } from '@mocks/app-testing.mock';
import { DEB, EXE, INSTALLERS, MAC, WINDOWS } from '@mocks/installers.mock';
import { getLibrary } from '@mocks/library.mock';

import { InstallersStore } from '@common/stores/installers.store';
import { SessionStore } from '@common/stores/session.store';

import { LibraryStore } from '../library/library.store';
import { TransfersStore } from '../transfers/transfers.store';

import { Layout } from './layout';

describe('Layout', () => {
    const api = getApi();
    const render = async (login?: string) => {
        TestBed.configureTestingModule({ providers: provideAppTesting(api) });
        await TestBed.inject(SessionStore).load();
        await TestBed.inject(InstallersStore).load();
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

    it('should offer the app before entering, first the one of the device', async () => {
        api.me.mockRejectedValue({ status: 401 });
        api.installers.mockResolvedValue(INSTALLERS);
        const agent = vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(WINDOWS);
        const links = (element: HTMLElement, selector: string) =>
            [...element.querySelectorAll(`app-get-app ${selector}`)].map((link) => link.getAttribute('href'));

        const windows = await render();
        expect(links(windows, 'a[ll-button]')).toStrictEqual([EXE.url]);
        expect(windows.querySelector('app-get-app')!.textContent).toMatch(/Windows.*1\.4\.0 · 5,6 MB.*También para/s);
        expect(links(windows, 'p a')).toHaveLength(3);
        expect(links(windows, 'p a')[0]).toBe(DEB.url);

        // There is none for it
        TestBed.resetTestingModule();
        agent.mockReturnValue(MAC);
        const mac = await render();
        expect(links(mac, 'a[ll-button]')).toStrictEqual([]);
        expect(links(mac, 'p a')).toHaveLength(4);

        TestBed.resetTestingModule();
        vi.stubGlobal('isTauri', true);
        expect((await render()).querySelector('app-get-app')).toBeNull();
        vi.unstubAllGlobals();

        // Enter is what matters
        TestBed.resetTestingModule();
        api.installers.mockRejectedValue(new Error('down'));
        const down = await render();
        expect(down.querySelector('app-get-app')).toBeNull();
        expect(down.querySelector('a[href="/auth/login"]')).not.toBeNull();
        agent.mockRestore();
        api.installers.mockResolvedValue([]);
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

    it('should take what arrives in any screen, and offer again what was already there', async () => {
        api.me.mockResolvedValue(ADA_ME);
        const element = await render();
        const transfers = TestBed.inject(TransfersStore);
        const upload = vi.spyOn(transfers, 'upload').mockReturnValue([]);
        api.uploads.known.mockResolvedValueOnce([0]);
        transfers.given.set({ files: [{ file: new File(['a'], 'a.jpg'), path: '' }], handles: [] });
        await vi.waitFor(() => expect(element.textContent).toContain('no se han subido otra vez: 1'));
        expect(upload).not.toHaveBeenCalled();

        [...element.querySelectorAll('button')].find(({ textContent }) => textContent!.includes('Subir de nuevo'))!.click();
        await vi.waitFor(() => expect(upload).toHaveBeenCalled(), { timeout: 5000 });
        TestBed.inject(LlDialog).closeAll();
    });

    it('should show how much there is in each screen, and what moves', async () => {
        api.me.mockResolvedValue(ADA_ME);
        api.tags.list.mockResolvedValue([]);
        api.folders.list.mockResolvedValue(getLibrary());
        const element = await render();
        await TestBed.inject(LibraryStore).load();
        const transfers = TestBed.inject(TransfersStore);
        const summary = vi.spyOn(transfers, 'summary').mockReturnValue({ percent: 42 } as never);
        TestBed.tick();
        const menu = element.querySelector('app-nav')!;
        const link = (path: string) => menu.querySelector<HTMLElement>(`a[href="${path}"]`)!;

        expect(link('/').getAttribute('aria-current')).toBe('page');
        expect(link('/drafts').textContent).toContain('3');
        expect(link('/trash').textContent).toContain('4');
        expect(link('/transfers').textContent).toContain('42 %');
        expect(menu.querySelector('ll-meter')!.textContent).toContain('5 GB de 20 GB');
        summary.mockRestore();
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
