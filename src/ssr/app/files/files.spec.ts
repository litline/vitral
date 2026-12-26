import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { of } from 'rxjs';

import { LcDialog } from '@xutyxd/lucernario/dialog';

import { ADA_ME, getApi } from '@mocks/api.mock';
import { provideAppTesting } from '@mocks/app-testing.mock';
import { getFile, getFolder, getLibrary, PHOTO, PHOTOS, TRAVEL, TRIPS, WORK } from '@mocks/library.mock';
import { getScreen } from '@mocks/screen.mock';

import { Upload } from '@package';
import { SessionStore } from '@common/stores/session.store';

import { UploadTransfer } from '../../../transfer/browser/upload-transfer.class';
import { TransfersStore } from '../transfers/transfers.store';

import { Files } from './files';
import { filesResolver } from './files.resolver';
import { FilesStore, Place } from './files.store';

describe('Files', () => {
    let api: ReturnType<typeof getApi>;

    const open = async ({ id, place = 'unclassified' }: { id?: string; place?: Place['in'] } = {}) => {
        TestBed.configureTestingModule({ providers: provideAppTesting(api) });
        await TestBed.inject(SessionStore).load();
        await TestBed.runInInjectionContext(() =>
            filesResolver({ params: { id }, data: { place } } as never, {} as never),
        );
        const fixture = TestBed.createComponent(Files);
        fixture.componentRef.setInput('id', id);
        fixture.componentRef.setInput('place', id ? undefined : place);
        document.body.append(fixture.nativeElement);
        await fixture.whenStable();

        return getScreen(fixture);
    };
    /** As if they had just been chosen. The API gives the id later */
    const choose = async (screen: Awaited<ReturnType<typeof open>>, ...names: string[]) => {
        const transfers = names.map((name) => ({ name, uploadId: undefined as string | undefined }));
        const upload = vi
            .spyOn(TestBed.inject(TransfersStore), 'upload')
            .mockReturnValue(transfers as unknown as UploadTransfer[]);
        const input = screen.all<HTMLInputElement>('input[type=file]')[0];
        Object.defineProperty(input, 'files', { value: names.map((name) => new File(['a'], name)) });
        input.dispatchEvent(new Event('change'));
        await screen.settle();
        expect(upload.mock.lastCall![0].map(({ name }) => name)).toStrictEqual(names);

        return transfers;
    };

    beforeEach(() => {
        api = getApi();
        api.me.mockResolvedValue(ADA_ME);
        api.files.list.mockResolvedValue({ data: [getFile('a', { tagIds: [2] })], next: 'a' });
        api.uploads.list.mockResolvedValue([]);
        api.tags.list.mockResolvedValue([PHOTO, TRAVEL, WORK]);
        api.folders.list.mockResolvedValue(getLibrary());
        [api.files.update, api.trash.add, api.trash.restore, api.trash.empty, api.files.delete].forEach((call) =>
            call.mockResolvedValue(),
        );
    });
    afterEach(() => {
        TestBed.inject(LcDialog).closeAll();
        document.body.replaceChildren();
    });

    describe('places', () => {
        it('should show the main folders and what is in none, and more files when asked', async () => {
            const screen = await open();
            expect(api.files.list).toHaveBeenCalledWith({ in: 'unclassified' });
            expect(screen.all('a[lc-folder]').map(({ textContent }) => textContent)).toStrictEqual([
                expect.stringMatching(/Fotos.*1.*foto/),
            ]);
            expect(screen.text()).toContain('Por preparar (3)');
            expect(screen.text()).toContain('Papelera (4)');
            expect(screen.all('tr[lc-row]')[0].textContent).toMatch(/a\.pdf.*viaje.*48,2 MB/s);
            expect(screen.all('lc-meter')[0].textContent).toContain('5 GB de 20 GB');

            api.files.list.mockResolvedValue({ data: [getFile('a'), getFile('b')] });
            await screen.press('Ver más');
            expect(api.files.list).toHaveBeenLastCalledWith({ in: 'unclassified', after: 'a' });
            expect(screen.all('tr[lc-row]')).toHaveLength(2);
            expect(screen.text()).not.toContain('Ver más');
        });

        it('should show a folder with its path, its rule and its folders', async () => {
            const screen = await open({ id: 'trips' });
            expect(api.files.list).toHaveBeenCalledWith({ folder: 'trips' });
            expect(screen.all('nav')[0].textContent).toMatch(/Ficheros.*Fotos/s);
            expect(screen.all('h1')[0].textContent).toContain('Viajes');
            expect(screen.all('header')[0].textContent).toContain('viaje');
            expect(screen.all('a[lc-folder]')).toHaveLength(0);
        });

        it('should say when the folder no longer exists', async () => {
            api.files.list.mockRejectedValue({ status: 404 });
            const screen = await open({ id: 'gone' });

            expect(screen.text()).toContain('Esta carpeta ya no existe');
            expect(screen.all('tr[lc-row]')).toHaveLength(0);
        });

        it.each([
            ['unclassified', getLibrary(), 'Todo está clasificado'],
            ['unclassified', getLibrary([]), 'Aún no hay ficheros'],
            ['drafts', getLibrary(), 'No queda nada por preparar'],
            ['trash', getLibrary(), 'La papelera está vacía'],
        ] as const)('should explain that %s is empty', async (place, library, text) => {
            api.files.list.mockResolvedValue({ data: [] });
            api.folders.list.mockResolvedValue(library);

            expect((await open({ place })).text()).toContain(text);
        });

        it('should not ask for anything of whoever can not enter', async () => {
            api.me.mockRejectedValue({ status: 401 });
            await open();

            expect(api.files.list).not.toHaveBeenCalled();
            expect(api.folders.list).not.toHaveBeenCalled();
            expect(TestBed.inject(FilesStore).files()).toStrictEqual([]);
        });

        it('should not show the files of the place before, when they arrive late', async () => {
            await open();
            const store = TestBed.inject(FilesStore);
            let answer!: (page: { data: ReturnType<typeof getFile>[] }) => void;
            api.files.list.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
            const late = store.open({ in: 'trash' });
            api.files.list.mockResolvedValue({ data: [getFile('drafts')] });
            await store.open({ in: 'drafts' });
            answer({ data: [getFile('trash')] });
            await late;

            expect(store.files().map(({ id }) => id)).toStrictEqual(['drafts']);
        });
    });

    describe('trash', () => {
        it('should move a file without asking, and bring it back', async () => {
            const screen = await open();
            api.files.list.mockResolvedValue({ data: [] });
            await screen.press('Mover a la papelera a.pdf');

            expect(api.trash.add).toHaveBeenCalledWith(['a']);
            expect(screen.all('tr[lc-row]')).toHaveLength(0);
            expect(screen.text()).toContain('«a.pdf» está en la papelera');

            api.files.list.mockResolvedValue({ data: [getFile('a')] });
            await screen.press('Deshacer');
            expect(api.trash.restore).toHaveBeenCalledWith(['a']);
            expect(screen.all('tr[lc-row]')).toHaveLength(1);
        });

        it('should keep the file when it can not be moved', async () => {
            api.trash.add.mockRejectedValue(new Error('down'));
            const screen = await open();
            await screen.press('Mover a la papelera a.pdf');

            expect(screen.all('tr[lc-row]')).toHaveLength(1);
            expect(screen.text()).toContain('No se ha podido hacer');
        });

        it('should delete for ever only after asking', async () => {
            const screen = await open({ place: 'trash' });
            const confirm = vi.spyOn(TestBed.inject(LcDialog), 'confirm').mockReturnValue(of(false));
            await screen.press('Borrar para siempre a.pdf');
            await screen.press('Vaciar la papelera');
            expect(confirm.mock.calls[0][0].message).toContain('«a.pdf»');
            expect(api.files.delete).not.toHaveBeenCalled();
            expect(api.trash.empty).not.toHaveBeenCalled();

            confirm.mockReturnValue(of(true));
            await screen.press('Borrar para siempre a.pdf');
            await screen.press('Vaciar la papelera');
            expect(api.files.delete).toHaveBeenCalledWith('a');
            expect(api.trash.empty).toHaveBeenCalled();
        });

        it('should work with many at once', async () => {
            api.files.list.mockResolvedValue({ data: ['a', 'b', 'c'].map((id) => getFile(id)) });
            const screen = await open({ place: 'trash' });
            const [all, first] = screen.all<HTMLInputElement>('table input[type=checkbox]');
            all.click();
            first.click();
            await screen.settle();
            expect(screen.text()).toContain('Seleccionados: 2');

            screen.all('[role=toolbar] button')[0].click();
            await screen.settle();
            expect(api.trash.restore).toHaveBeenCalledWith(['b', 'c']);
            expect(screen.text()).not.toContain('Seleccionados');
        });
    });

    describe('uploads', () => {
        it('should offer to prepare what is chosen, and say where it will show up', async () => {
            const screen = await open();
            const [transfer] = await choose(screen, 'IMG_1.jpg');
            expect(screen.field('Nombre').value).toBe('IMG_1.jpg');
            expect(screen.text()).toContain('No estará en ninguna carpeta');

            await screen.write('Nombre', 'Playa.jpg');
            await screen.pick('Etiquetas', 'FÓT');
            expect(screen.text()).toContain('Aparecerá en Fotos.');
            await screen.pick('Etiquetas', 'via');
            expect(screen.text()).toContain('Aparecerá en Fotos y Viajes.');
            await screen.press('Guardar');
            expect(screen.all('app-file-dialog')).toHaveLength(0);
            // Its turn has not arrived
            expect(api.files.update).not.toHaveBeenCalled();

            transfer.uploadId = 'known';
            TestBed.inject(FilesStore).prepare([], {});
            expect(api.files.update).toHaveBeenCalledExactlyOnceWith({
                ids: ['known'],
                name: 'Playa.jpg',
                description: '',
                addTags: [1, 2],
                removeTags: [],
            });
        });

        it('should offer the tags of the folder where they are uploaded, and leave them for later', async () => {
            const screen = await open({ id: 'trips' });
            await choose(screen, 'a', 'b');
            expect(screen.text()).toContain('Preparar 2 ficheros');
            expect(screen.all('app-item-picker lc-tag').map(({ textContent }) => textContent!.trim())).toStrictEqual([
                expect.stringContaining('foto'),
                expect.stringContaining('viaje'),
            ]);

            await screen.press('Más tarde');
            expect(screen.all('app-file-dialog')).toHaveLength(0);
            expect(api.files.update).not.toHaveBeenCalled();
        });

        it('should insist when what was written could not be sent, but not when it was cancelled', async () => {
            await open();
            vi.useFakeTimers();

            try {
                const store = TestBed.inject(FilesStore);
                const transfer = { uploadId: 'known' } as UploadTransfer;
                api.files.update.mockRejectedValueOnce({ status: 503 });
                store.prepare([transfer], { addTags: [1] });
                await vi.advanceTimersByTimeAsync(6000);
                expect(api.files.update).toHaveBeenCalledTimes(2);

                api.files.update.mockRejectedValueOnce({ status: 404 });
                store.prepare([transfer], { addTags: [1] });
                await vi.advanceTimersByTimeAsync(20_000);
                expect(api.files.update).toHaveBeenCalledTimes(3);
            } finally {
                vi.useRealTimers();
            }
        });

        it('should ask for the list again once, when many finish', async () => {
            const screen = await open();
            api.files.list.mockClear();
            api.files.list.mockResolvedValue({ data: [getFile('new'), getFile('a')] });
            const { uploaded } = TestBed.inject(TransfersStore);
            uploaded.next(getFile('new'));
            uploaded.next(getFile('other'));
            await vi.waitFor(() => expect(api.files.list).toHaveBeenCalledTimes(1));
            await screen.settle();

            expect(screen.all('tr[lc-row]')).toHaveLength(2);
        });

        it('should offer to go on with what another visit left, or to forget it', async () => {
            api.uploads.list.mockResolvedValue([{ id: 'half', name: 'half.mkv' } as Upload]);
            api.uploads.cancel.mockResolvedValue();
            const screen = await open();
            expect(screen.text()).toContain('half.mkv');

            await screen.press('Descartar');
            expect(api.uploads.cancel).toHaveBeenCalledWith('half');
            expect(screen.text()).not.toContain('half.mkv');
        });

        it('should download', async () => {
            const screen = await open();
            const download = vi.spyOn(TestBed.inject(TransfersStore), 'download').mockReturnValue();
            await screen.press('Descargar a.pdf');

            expect(download).toHaveBeenCalledWith(getFile('a', { tagIds: [2] }));
        });
    });

    describe('editor', () => {
        it('should change a file, and say which folders it leaves', async () => {
            api.files.list.mockResolvedValue({ data: [getFile('a', { tagIds: [1, 2], description: 'Una tarde' })] });
            const screen = await open({ id: 'photos' });
            await screen.press('a.pdf');
            expect(screen.field('Descripción').value).toBe('Una tarde');

            screen.all('app-item-picker .lc-tag__remove')[1].click();
            await screen.settle();
            expect(screen.text()).toContain('Dejará de estar en Viajes.');
            expect(screen.text()).not.toContain('No estará en ninguna');
            await screen.press('Guardar');

            expect(api.files.update).toHaveBeenCalledWith({
                ids: ['a'],
                name: 'a.pdf',
                description: 'Una tarde',
                addTags: [],
                removeTags: [2],
            });
        });

        it('should change the tags of many, without touching what is not asked', async () => {
            api.files.list.mockResolvedValue({
                data: [getFile('a', { tagIds: [1, 2] }), getFile('b', { tagIds: [1, 3] })],
            });
            const screen = await open();
            screen.all('table input[type=checkbox]')[0].click();
            await screen.settle();
            await screen.press('Etiquetar');
            expect(screen.text()).toContain('Solo en algunos');

            // The common one, and the work of only one
            screen.all('app-item-picker .lc-tag__remove')[0].click();
            await screen.settle();
            screen.all('.file-dialog__some .lc-tag__remove')[0].click();
            await screen.settle();
            await screen.press('Guardar');

            expect(api.files.update).toHaveBeenCalledWith({ ids: ['a', 'b'], addTags: [], removeTags: [1, 3] });
        });

        it('should create the tag that is not there, and keep what is written when it fails', async () => {
            api.tags.create.mockResolvedValue({ id: 9, name: 'playa', hue: 'water', files: 0 });
            api.files.update.mockRejectedValue(new Error('down'));
            const screen = await open();
            await screen.press('a.pdf');
            await screen.pick('Etiquetas', 'playa');
            expect(api.tags.create).toHaveBeenCalledWith({ name: 'playa', hue: expect.any(String) });

            await screen.press('Guardar');
            expect(api.files.update.mock.lastCall![0]).toMatchObject({ addTags: [9] });
            expect(screen.all('app-file-dialog lc-alert')).toHaveLength(1);
            expect(screen.all('app-item-picker lc-tag')).toHaveLength(2);
        });
    });

    describe('folders', () => {
        it('should create one where the user is, and go to it', async () => {
            api.folders.create.mockResolvedValue(getFolder('new', 'Nueva', [[{ tag: 3 }]]));
            const screen = await open({ id: 'photos' });
            const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
            await screen.press('Nueva carpeta');
            await screen.write('Nombre', 'Trabajo');
            expect(screen.button('Guardar').disabled).toBe(true);

            await screen.pick('Tiene alguna de estas', 'trab');
            await screen.press('Añadir condición');
            await screen.pick('Tiene alguna de estas', 'via');
            await screen.pick('Tiene alguna de estas', 'fotos');
            await screen.pick('No tiene ninguna', 'foto');
            expect(screen.text()).toContain('trabajo y (viaje o Fotos), menos lo de foto');
            await screen.press('Guardar');

            expect(api.folders.create).toHaveBeenCalledWith({
                name: 'Trabajo',
                parentId: 'photos',
                rule: { all: [{ any: [{ tag: 3 }] }, { any: [{ tag: 2 }, { folder: 'photos' }] }], none: [{ tag: 1 }] },
            });
            expect(navigate).toHaveBeenCalledWith(['/folders', 'new']);
        });

        it('should not offer the folders that need this one, and explain what the API refuses', async () => {
            api.folders.update.mockRejectedValueOnce({ status: 409, code: 'FOLDER_EXISTS' }).mockResolvedValue();
            const screen = await open({ id: 'photos' });
            await screen.press('Editar la carpeta');
            await screen.write('No tiene ninguna', 'viajes');
            // Only to create a tag
            expect(screen.all('lc-option').map(({ textContent }) => textContent!.trim())).toStrictEqual([
                'Crear «viajes»',
            ]);
            await screen.write('No tiene ninguna', '');

            await screen.press('Guardar');
            expect(screen.text()).toContain('Ya hay una carpeta con ese nombre');
            await screen.press('Guardar');
            expect(screen.all('app-folder-dialog')).toHaveLength(0);
            expect(api.folders.update).toHaveBeenLastCalledWith('photos', {
                name: 'Fotos',
                parentId: null,
                rule: PHOTOS.rule,
            });
        });

        it('should delete one with what it has inside, only after asking', async () => {
            api.folders.delete.mockResolvedValue();
            const screen = await open({ id: 'photos' });
            const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
            const confirm = vi.spyOn(TestBed.inject(LcDialog), 'confirm').mockReturnValue(of(true));
            await screen.press('Borrar la carpeta');

            expect(confirm.mock.calls[0][0].message).toContain('las que tiene dentro (1)');
            expect(api.folders.delete).toHaveBeenCalledWith('photos');
            expect(navigate).toHaveBeenCalledWith(['/']);
        });

        it('should say who uses it, instead of deleting it', async () => {
            api.folders.list.mockResolvedValue(
                getLibrary([PHOTOS, TRIPS, getFolder('user', 'Selección', [[{ folder: 'trips' }]])]),
            );
            const screen = await open({ id: 'photos' });
            await screen.press('Borrar la carpeta');

            expect(screen.text()).toContain('la usan las reglas de Selección');
            expect(api.folders.delete).not.toHaveBeenCalled();
        });
    });
});
