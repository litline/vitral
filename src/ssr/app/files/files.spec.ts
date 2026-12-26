import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { of } from 'rxjs';

import { LcDialog } from '@xutyxd/lucernario/dialog';

import { ADA_ME, getApi } from '@mocks/api.mock';
import { provideAppTesting } from '@mocks/app-testing.mock';
import { getFile, getFolder, getLibrary, PHOTO, PHOTOS, TRAVEL, TRIPS, WORK } from '@mocks/library.mock';
import { getScreen } from '@mocks/screen.mock';

import { Upload, UploadCreate } from '@package';
import { SessionStore } from '@common/stores/session.store';

import { NativeApp } from '../../../transfer/app/native-app.class';
import { IUploadRecord } from '../../../transfer/browser/memory/memory-record.type';
import { TransferMemory } from '../../../transfer/browser/memory/transfer-memory.class';
import { Patch } from '../../../metadata/patch.type';
import { UploadTransfer } from '../../../transfer/browser/upload-transfer.class';
import { TransfersStore } from '../transfers/transfers.store';

import { Files } from './files';
import { filesResolver } from './files.resolver';
import { FilesStore, Place } from './files.store';

const getUpload = (id: string, name: string, path = '') =>
    ({ id, name, originalName: name, path, size: 1, modifiedAt: '2026-01-01T00:00:00.000Z' }) as Upload;

/** Reads what it is told, and the API gives it an id when it starts */
function getTransfer(name: string, { path = '', metadata = {}, location = [] as Patch[] } = {}) {
    const upload = { id: 'known', token: 'token', partSize: 10, parts: [] } as unknown as Upload;
    const create = vi.fn(async (_file: UploadCreate) => upload);
    const calls = { create, complete: () => new Promise<never>(() => {}), cancel: async () => {} };
    const transfer = new UploadTransfer({ file: new File(['a'], name), path }, calls, { add: () => {} } as never, () => {});
    vi.spyOn(transfer, 'found', 'get').mockReturnValue({ metadata, location });
    vi.spyOn(transfer, 'looked', 'get').mockReturnValue(true);
    vi.spyOn(transfer, 'read').mockResolvedValue({ metadata, location });

    return Object.assign(transfer, { create });
}

describe('Files', () => {
    let api: ReturnType<typeof getApi>;

    const open = async ({ id, place = 'unclassified', q }: { id?: string; place?: Place['in'] | 'search'; q?: string } = {}) => {
        TestBed.configureTestingModule({ providers: provideAppTesting(api) });
        await TestBed.inject(SessionStore).load();
        await TestBed.runInInjectionContext(() =>
            filesResolver({ params: { id }, data: { place }, queryParams: { q } } as never, {} as never),
        );
        const fixture = TestBed.createComponent(Files);
        fixture.componentRef.setInput('id', id);
        fixture.componentRef.setInput('place', id ? undefined : place);
        fixture.componentRef.setInput('q', q);
        document.body.append(fixture.nativeElement);
        await fixture.whenStable();

        return getScreen(fixture);
    };
    /** As if they had just been chosen. The API gives the id later */
    const choose = async (screen: Awaited<ReturnType<typeof open>>, ...names: string[]) => {
        const transfers = names.map((name) => getTransfer(name));
        const upload = vi
            .spyOn(TestBed.inject(TransfersStore), 'upload')
            .mockReturnValue(transfers);
        const input = screen.all<HTMLInputElement>('input[type=file]')[0];
        Object.defineProperty(input, 'files', { value: names.map((name) => new File(['a'], name)) });
        input.dispatchEvent(new Event('change'));
        await screen.settle();
        expect(upload.mock.lastCall![0].map(({ file }) => file.name)).toStrictEqual(names);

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
            const [transfer] = await choose(screen, 'IMG_1');
            expect(screen.field('Nombre').value).toBe('IMG_1');
            expect(screen.text()).toContain('No estará en ninguna carpeta');

            await screen.write('Nombre', 'Playa.jpg');
            await screen.pick('Etiquetas', 'FÓT');
            expect(screen.text()).toContain('Aparecerá en Fotos.');
            await screen.pick('Etiquetas', 'via');
            expect(screen.text()).toContain('Aparecerá en Fotos y Viajes.');
            await screen.press('Guardar');
            expect(screen.all('app-file-dialog')).toHaveLength(0);

            // Its turn had not arrived: it goes with the file
            await transfer.start();
            expect(transfer.create.mock.lastCall![0].prepared).toStrictEqual({
                name: 'Playa.jpg',
                description: '',
                tagIds: [1, 2],
            });
            TestBed.inject(FilesStore).prepare([], { tagIds: [] });
            expect(api.files.update).not.toHaveBeenCalled();
        });

        it('should tell the API what was decided after it knew the file', async () => {
            const screen = await open();
            const [transfer] = await choose(screen, 'IMG_1');
            await transfer.start();
            await screen.write('Nombre', 'Playa.jpg');
            await screen.pick('Etiquetas', 'via');
            await screen.press('Guardar');

            expect(api.files.update).toHaveBeenCalledExactlyOnceWith({
                ids: ['known'],
                name: 'Playa.jpg',
                description: '',
                addTags: [2],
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
            const transfer = getTransfer('a');
            await transfer.start();
            vi.useFakeTimers();

            try {
                const store = TestBed.inject(FilesStore);
                api.files.update.mockRejectedValueOnce({ status: 503 });
                store.prepare([transfer], { tagIds: [1] });
                await vi.advanceTimersByTimeAsync(6000);
                expect(api.files.update).toHaveBeenCalledTimes(2);

                api.files.update.mockRejectedValueOnce({ status: 404 });
                store.prepare([transfer], { tagIds: [1] });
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
            api.uploads.list.mockResolvedValue([getUpload('half', 'half.mkv')]);
            api.uploads.cancel.mockResolvedValue();
            const screen = await open();
            expect(screen.text()).toContain('half.mkv');

            await screen.press('Descartar');
            expect(api.uploads.cancel).toHaveBeenCalledWith('half');
            expect(screen.text()).not.toContain('half.mkv');
        });

        describe('suggestions', () => {
            const suggested = (screen: Awaited<ReturnType<typeof open>>) =>
                screen
                    .all('.file-dialog__some lc-tag')
                    .map(({ firstElementChild }) => firstElementChild!.parentElement!.textContent!)
                    .map((text) => text.replace(/\s+/g, ' ').trim());
            /** A folder with photos, one of them with its place, and a song */
            const chooseFolder = async (screen: Awaited<ReturnType<typeof open>>) => {
                const metadata = { takenAt: '2024-05-01T10:00:00' };
                const location = [{ offset: 0, bytes: new Uint8Array(1) }];
                const transfers = [
                    getTransfer('a.jpg', { path: 'Fotos/Roma', metadata, location }),
                    getTransfer('b.jpg', { path: 'Fotos' }),
                    getTransfer('c.mp3', { path: 'Fotos/Roma' }),
                ];
                vi.spyOn(TestBed.inject(TransfersStore), 'upload').mockReturnValue(transfers);
                const input = screen.all<HTMLInputElement>('input[type=file]')[1];
                Object.defineProperty(input, 'files', {
                    value: transfers.map(({ file }) => file),
                    configurable: true,
                });
                input.dispatchEvent(new Event('change'));
                await screen.settle();

                return transfers;
            };

            beforeEach(() => {
                let id = 10;
                api.tags.create.mockImplementation(async ({ name, hue }) => ({ id: id++, name, hue, files: 0 }));
                api.folders.create.mockImplementation(async (folder) => ({ ...folder, id: folder.name, files: 0 }) as never);
            });

            it('should offer tags by type, folder and year, and create only the ones that are left', async () => {
                const screen = await open();
                const transfers = await chooseFolder(screen);
                expect(suggested(screen)).toStrictEqual([
                    expect.stringMatching(/^foto \(2\)/),
                    expect.stringMatching(/^música \(1\)/),
                    expect.stringMatching(/^Fotos(?! \()/),
                    expect.stringMatching(/^Roma \(2\)/),
                    expect.stringMatching(/^2024 \(1\)/),
                ]);
                expect(screen.text()).toContain('Aparecerá en Fotos.');
                expect(api.tags.create).not.toHaveBeenCalled();

                screen.all('.file-dialog__some .lc-tag__remove')[1].click();
                await screen.settle();
                await screen.press('Guardar');

                expect(api.tags.create.mock.calls.map(([{ name }]) => name)).toStrictEqual(['Fotos', 'Roma', '2024']);
                expect(transfers.map(({ plan }) => plan!.tagIds)).toStrictEqual([[1, 10, 11, 12], [1, 10], [10, 11]]);
                expect(api.folders.create).not.toHaveBeenCalled();
            });

            it('should create the same folders when it is asked, using the ones that are there', async () => {
                const screen = await open();
                await chooseFolder(screen);
                expect(screen.text()).toContain('Fotos y Roma');
                screen.all('.file-dialog__option input[type=checkbox]')[0].click();
                await screen.settle();
                await screen.press('Guardar');

                expect(api.folders.create).toHaveBeenCalledExactlyOnceWith({
                    name: 'Roma',
                    parentId: 'photos',
                    rule: { all: [{ any: [{ tag: 12 }] }], none: [] },
                });
            });

            it('should decide what to do with the location, starting from the settings', async () => {
                api.me.mockResolvedValue({ ...ADA_ME, removeLocation: true });
                const screen = await open();
                const decide = vi.spyOn(TestBed.inject(TransfersStore), 'decide');
                let transfers = await chooseFolder(screen);
                expect(screen.text()).toContain('Dicen dónde se hicieron: 1 de 3.');
                screen.all('.file-dialog__option lc-slide-toggle [role=switch]')[0].click();
                await screen.settle();
                await screen.press('Guardar');
                expect(transfers[0].removeLocation).toBe(false);

                // Without saying anything, the one of the settings
                transfers = await chooseFolder(screen);
                await screen.press('Más tarde');
                expect(decide).toHaveBeenLastCalledWith(transfers, true);
                expect(transfers[0].removeLocation).toBe(true);
            });

            it('should keep what was created when something fails, and let try again', async () => {
                const screen = await open();
                await chooseFolder(screen);
                api.tags.create.mockImplementationOnce(async ({ name }) => ({ ...PHOTO, id: 50, name }));
                api.tags.create.mockRejectedValueOnce({ status: 503 });
                await screen.press('Guardar');
                expect(screen.text()).toContain('No se ha podido hacer');

                await screen.press('Guardar');
                expect(screen.all('app-file-dialog')).toHaveLength(0);
                expect(api.tags.create.mock.calls.map(([{ name }]) => name)).toStrictEqual([
                    'música',
                    'Fotos',
                    'Fotos',
                    'Roma',
                    '2024',
                ]);
            });

            it('should also offer them for what was left to prepare', async () => {
                const metadata = { takenAt: '2024-05-01T10:00:00' };
                const draft = { ready: false, metadata, path: 'Roma' };
                api.files.list.mockResolvedValue({ data: [getFile('a', draft)] });
                const screen = await open({ place: 'drafts' });
                await screen.press('a.pdf');
                expect(suggested(screen)).toHaveLength(3);
                await screen.press('Guardar');

                expect(api.files.update).toHaveBeenCalledWith({
                    ids: ['a'],
                    name: 'a.pdf',
                    description: '',
                    addTags: [10, 11, 12],
                    removeTags: [],
                });
            });
        });

        it('should not upload again what is already here, unless it is asked', async () => {
            const screen = await open();
            api.uploads.known.mockResolvedValue([1]);
            await choose(screen, 'new.jpg');
            await screen.press('Más tarde');
            const store = TestBed.inject(TransfersStore);
            const upload = vi.mocked(store.upload);
            const input = screen.all<HTMLInputElement>('input[type=file]')[1];
            const names = ['new.jpg', 'old.jpg', 'Thumbs.db'];
            const files = names.map((name) =>
                Object.defineProperty(new File(['a'], name), 'webkitRelativePath', { value: `Fotos/${name}` }),
            );
            Object.defineProperty(input, 'files', { value: files });
            input.dispatchEvent(new Event('change'));
            await screen.settle();
            expect(upload.mock.lastCall![0]).toStrictEqual([{ file: files[0], path: 'Fotos' }]);
            await screen.press('Más tarde');
            expect(screen.text()).toContain('no se han subido otra vez: 1');

            await screen.press('Subir de nuevo');
            expect(upload.mock.lastCall![0]).toStrictEqual([{ file: files[1], path: 'Fotos' }]);
            expect(screen.text()).not.toContain('no se han subido otra vez');
        });

        it('should take from the app what is chosen and what is dropped', async () => {
            vi.stubGlobal('isTauri', true);
            const picked = (name: string) => ({
                files: [{ file: new File(['a'], name), path: '' }],
                handles: [{ root: 'r1' }],
            });
            const pick = vi.spyOn(NativeApp.prototype, 'pick').mockResolvedValue(picked('chosen.jpg'));
            const screen = await open();
            const store = TestBed.inject(TransfersStore);
            const upload = vi.spyOn(store, 'upload').mockReturnValue([]);

            await screen.press('Subir carpeta');
            await vi.waitFor(() => expect(upload.mock.lastCall![0][0].file.name).toBe('chosen.jpg'));
            expect(pick).toHaveBeenCalledWith(true);
            expect(upload.mock.lastCall![1]).toStrictEqual([{ root: 'r1' }]);

            store.given.set(picked('dropped.jpg'));
            await vi.waitFor(() => expect(upload.mock.lastCall![0][0].file.name).toBe('dropped.jpg'));
            expect(store.given()).toBeUndefined();

            store.given.set({ files: [], handles: [] });
            await vi.waitFor(() => expect(document.body.textContent).toContain('No hay nada que se pueda leer'));
            vi.unstubAllGlobals();
        });

        it.each([
            // Chrome: without choosing anything
            ['reading them again', [{} as FileSystemHandle]],
            ['with the same folder', []],
        ])('should go on with what this browser remembers, %s', async (_, handles) => {
            const entry = { path: 'Fotos', name: 'a.jpg', size: 1, modifiedAt: 5 };
            const record: IUploadRecord = { id: 'r', kind: 'upload', user: 'ada', at: 0, handles, entries: [entry, entry] };
            vi.spyOn(TransferMemory.prototype, 'take').mockResolvedValue([record]);
            const screen = await open();
            const store = TestBed.inject(TransfersStore);
            const goOn = vi.spyOn(store, 'goOn').mockResolvedValue(1);
            const discard = vi.spyOn(store, 'discard').mockResolvedValue();

            store.init();
            await screen.settle();
            expect(screen.text()).toMatch(/Subida a medias a\.jpg y 1 más/);

            if (handles.length) {
                await screen.press('Seguir');
                expect(goOn).toHaveBeenLastCalledWith(record, undefined, new Set([1, 2, 3]));
            } else {
                const input = screen.all<HTMLInputElement>('input[type=file]')[1];
                const click = vi.spyOn(input, 'click').mockReturnValue();
                await screen.press('Elegir');
                expect(click).toHaveBeenCalled();
                const file = new File(['a'], 'a.jpg');
                Object.defineProperty(file, 'webkitRelativePath', { value: 'Fotos/a.jpg' });
                Object.defineProperty(input, 'files', { value: [file] });
                input.dispatchEvent(new Event('change'));
                await screen.settle();
                // What is chosen is only for that
                expect(goOn).toHaveBeenLastCalledWith(record, [{ file, path: 'Fotos' }], new Set([1, 2, 3]));
                expect(api.uploads.known).not.toHaveBeenCalled();
            }

            expect(screen.text()).toContain('No se han encontrado, o han cambiado: 1');
            await screen.press('Descartar');
            expect(discard).toHaveBeenCalledWith(record, []);
        });

        it('should not ask for a file until it is known that it is not remembered', async () => {
            api.uploads.list.mockResolvedValue([getUpload('half', 'half.mkv')]);
            let remember: (records: IUploadRecord[]) => void = () => {};
            vi.spyOn(TransferMemory.prototype, 'take').mockReturnValue(new Promise((resolve) => (remember = resolve)));
            const screen = await open();
            TestBed.inject(TransfersStore).init();
            await screen.settle();
            expect(screen.text()).not.toContain('Subida sin terminar');

            remember([]);
            await screen.settle();
            expect(screen.text()).toContain('Subida sin terminar');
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
            await screen.press('Editar');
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
            await screen.press('Editar');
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

    describe('search', () => {
        it('should show the files and the folders with it', async () => {
            const screen = await open({ place: 'search', q: 'fótos' });

            expect(api.files.list).toHaveBeenCalledWith({ search: 'fótos' });
            expect(screen.all('a[lc-folder]')).toHaveLength(1);
            expect(screen.all('tr[lc-row]')).toHaveLength(1);
            expect(screen.field('Buscar ficheros y carpetas')).toBe(document.activeElement);
        });

        it('should not ask when there is nothing written, and say when there is nothing', async () => {
            const screen = await open({ place: 'search' });
            expect(api.files.list).not.toHaveBeenCalled();
            expect(screen.text()).toContain('¿Qué buscas?');

            api.files.list.mockResolvedValue({ data: [] });
            document.body.replaceChildren();
            TestBed.resetTestingModule();
            expect((await open({ place: 'search', q: 'nada' })).text()).toContain('No hay nada con eso');
        });

        it('should look for it while the user writes, only in its screen', async () => {
            const screen = await open({ place: 'search', q: 'a' });
            const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
            await screen.write('Buscar', 'playa ');
            expect(navigate).not.toHaveBeenCalled();
            await vi.waitFor(() =>
                expect(navigate).toHaveBeenCalledWith(['/search'], { queryParams: { q: 'playa' }, replaceUrl: true }),
            );
        });

        it('should go to its screen from another one', async () => {
            const screen = await open();
            const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
            await screen.write('Buscar', 'playa');
            screen.all('form[role=search]')[0].dispatchEvent(new Event('submit', { cancelable: true }));

            expect(navigate).toHaveBeenCalledExactlyOnceWith(['/search'], {
                queryParams: { q: 'playa' },
                replaceUrl: false,
            });
        });
    });

    describe('details', () => {
        const metadata = { camera: 'Canon EOS R6', width: 60, height: 40, takenAt: '2026-08-03T18:20:01', duration: 65 };
        const file = getFile('a', { tagIds: [1], path: 'Fotos/Roma', metadata, hasLocation: true });

        beforeEach(() => api.files.list.mockResolvedValue({ data: [file] }));

        it('should show what is known of a file, and let it change', async () => {
            const screen = await open();
            await screen.press('a.pdf');
            const text = screen.all('app-file-details')[0].textContent!.replace(/\s+/g, ' ');
            ['foto', 'Fotos', 'Canon EOS R6', '60 × 40', '1:05', '3 ago 2026, 18:20:01', 'Fotos/Roma'].forEach((fact) =>
                expect(text).toContain(fact),
            );

            await screen.press('Editar');
            expect(screen.field('Nombre').value).toBe('a.pdf');
        });

        it('should take the location out only after asking', async () => {
            api.files.removeLocation.mockResolvedValue();
            const screen = await open();
            const confirm = vi.spyOn(TestBed.inject(LcDialog), 'confirm').mockReturnValue(of(false));
            await screen.press('a.pdf');
            await screen.press('Quitar la ubicación');
            expect(api.files.removeLocation).not.toHaveBeenCalled();

            confirm.mockReturnValue(of(true));
            await screen.press('Quitar la ubicación');
            expect(api.files.removeLocation).toHaveBeenCalledWith('a');
            expect(screen.text()).not.toContain('Guarda la ubicación');
        });

        it('should download it', async () => {
            const screen = await open();
            const download = vi.spyOn(TestBed.inject(TransfersStore), 'download').mockReturnValue();
            await screen.press('a.pdf');
            screen
                .all('app-file-details button')
                .find(({ textContent }) => textContent!.includes('Descargar'))!
                .click();

            expect(download).toHaveBeenCalledWith(file);
        });
    });
});
