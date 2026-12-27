import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';

import { LlDialog } from '@litline/design/dialog';

import { ADA_ME, getApi } from '@mocks/api.mock';
import { provideAppTesting } from '@mocks/app-testing.mock';
import { getLibrary, PHOTO, TRAVEL, WORK } from '@mocks/library.mock';
import { getScreen } from '@mocks/screen.mock';

import { SessionStore } from '@common/stores/session.store';

import { libraryResolver } from '../files/files.resolver';

import { Tags } from './tags';

describe('Tags', () => {
    let api: ReturnType<typeof getApi>;

    const open = async () => {
        TestBed.configureTestingModule({ providers: provideAppTesting(api) });
        await TestBed.inject(SessionStore).load();
        await TestBed.runInInjectionContext(() => libraryResolver({} as never, {} as never));
        const fixture = TestBed.createComponent(Tags);
        document.body.append(fixture.nativeElement);
        await fixture.whenStable();

        return getScreen(fixture);
    };

    beforeEach(() => {
        api = getApi();
        api.me.mockResolvedValue(ADA_ME);
        api.tags.list.mockResolvedValue([PHOTO, WORK, TRAVEL]);
        api.folders.list.mockResolvedValue(getLibrary());
    });
    afterEach(() => {
        TestBed.inject(LlDialog).closeAll();
        document.body.replaceChildren();
    });

    it('should show each one with its files and the folders that use it', async () => {
        const rows = (await open()).all('tr[ll-row]').map(({ textContent }) => textContent);

        expect(rows[0]).toMatch(/foto.*2.*Fotos/s);
        expect(rows[1]).not.toContain('Fotos');
    });

    it('should create one, and explain that the name is taken', async () => {
        api.tags.create.mockRejectedValueOnce({ status: 409, code: 'TAG_EXISTS' });
        api.tags.create.mockResolvedValueOnce({ id: 9, name: 'playa', hue: 'pink', files: 0 });
        const screen = await open();
        await screen.press('Nueva etiqueta');
        await screen.write('Nombre', 'playa');
        await screen.press('Rosa');
        await screen.press('Guardar');
        expect(screen.text()).toContain('Ya hay una etiqueta con ese nombre');

        await screen.press('Guardar');
        expect(api.tags.create).toHaveBeenLastCalledWith({ name: 'playa', hue: 'pink' });
        expect(screen.all('tr[ll-row]')).toHaveLength(4);
    });

    it('should change the name and keep the color', async () => {
        api.tags.update.mockResolvedValue();
        const screen = await open();
        await screen.press('Editar viaje');
        await screen.write('Nombre', 'viajes');
        await screen.press('Guardar');

        expect(api.tags.update).toHaveBeenCalledWith(2, { name: 'viajes', hue: 'red' });
        expect(screen.all('app-tag-dialog')).toHaveLength(0);
    });

    it('should let it have again the color of its folder', async () => {
        api.tags.update.mockResolvedValue();
        const screen = await open();
        await screen.press('Editar viaje');
        await screen.press('Automático');
        expect(screen.text()).toContain('el color de su carpeta principal');
        await screen.press('Guardar');

        expect(api.tags.update).toHaveBeenCalledWith(2, { name: 'viaje', hue: null });
    });

    it('should delete only the ones that no folder uses', async () => {
        api.tags.delete.mockResolvedValue();
        const screen = await open();
        const confirm = vi.spyOn(TestBed.inject(LlDialog), 'confirm').mockReturnValue(of(true));
        await screen.press('Borrar foto');
        expect(screen.text()).toContain('la usan las reglas de Fotos');
        expect(confirm).not.toHaveBeenCalled();

        await screen.press('Borrar trabajo');
        expect(api.tags.delete).toHaveBeenCalledExactlyOnceWith(3);
    });
});
