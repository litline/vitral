import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { of } from 'rxjs';

import { LlDialog } from '@litline/design/dialog';

import { ADA_ME, getApi } from '@mocks/api.mock';
import { provideAppTesting } from '@mocks/app-testing.mock';
import { getFile, getFolder, getLibrary, PHOTO, PHOTOS, TRAVEL, TRIPS, WORK } from '@mocks/library.mock';
import { getScreen } from '@mocks/screen.mock';

import { Upload, UploadCreate } from '@package';
import { FeedbackService } from '@common/services/feedback.service';
import { SessionStore } from '@common/stores/session.store';

import { NativeApp } from '../../../transfer/app/native-app.class';
import { Patch } from '../../../metadata/patch.type';
import { UploadTransfer } from '../../../transfer/browser/upload-transfer.class';
import { ITransferItem, TransfersStore } from '../transfers/transfers.store';

import { Files } from './files';
import { filesResolver } from './files.resolver';
import { FilesStore, Place } from './files.store';
import { UploadsService } from './uploads.service';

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

    const open = async ({
        id,
        place = 'unclassified',
        q,
        file,
    }: { id?: string; place?: Place['in'] | 'search'; q?: string; file?: string } = {}) => {
        TestBed.configureTestingModule({ providers: provideAppTesting(api) });
        await TestBed.inject(SessionStore).load();
        const arrival = await TestBed.runInInjectionContext(() =>
            filesResolver({ params: { id }, data: { place }, queryParams: { q } } as never, {} as never),
        );
        const fixture = TestBed.createComponent(Files);
        fixture.componentRef.setInput('arrival', arrival);
        fixture.componentRef.setInput('id', id);
        fixture.componentRef.setInput('place', id ? undefined : place);
        fixture.componentRef.setInput('q', q);
        fixture.componentRef.setInput('file', file);
        document.body.append(fixture.nativeElement);
        await fixture.whenStable();

        return getScreen(fixture);
    };
    /** What a person chooses in the window of the browser */
    const give = async (screen: Awaited<ReturnType<typeof open>>, button: 'Subir' | 'Subir carpeta', files: File[]) => {
        await screen.press(button);
        const input = screen.all<HTMLInputElement>('input[type=file]')[0];
        expect(input.webkitdirectory).toBe(button === 'Subir carpeta');
        Object.defineProperty(input, 'files', { value: files });
        input.dispatchEvent(new Event('change'));
        await screen.settle();
        expect(screen.all('input[type=file]')).toHaveLength(0);
    };
    /** As if they had just been chosen. The API gives the id later */
    const choose = async (screen: Awaited<ReturnType<typeof open>>, ...names: string[]) => {
        const transfers = names.map((name) => getTransfer(name));
        const upload = vi
            .spyOn(TestBed.inject(TransfersStore), 'upload')
            .mockReturnValue(transfers);
        await give(
            screen,
            'Subir',
            names.map((name) => new File(['a'], name)),
        );
        // Its dialog is loaded the first time
        await vi.waitFor(
            () => expect(upload.mock.lastCall?.[0].map(({ file }) => file.name)).toStrictEqual(names),
            { timeout: 5000 },
        );
        await screen.settle();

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
        TestBed.inject(LlDialog).closeAll();
        document.body.replaceChildren();
    });

    describe('places', () => {
        it('should show the main folders and what is in none, and more files when asked', async () => {
            const screen = await open();
            expect(api.files.list).toHaveBeenCalledWith({ in: 'unclassified' });
            expect(screen.all('a[ll-folder]').map(({ textContent }) => textContent)).toStrictEqual([
                expect.stringMatching(/Fotos.*1.*foto/),
            ]);
            expect(screen.all('tr[ll-row]')[0].textContent).toMatch(/a\.pdf.*viaje.*48,2 MB/s);

            api.files.list.mockResolvedValue({ data: [getFile('a'), getFile('b')] });
            await screen.press('Ver más');
            expect(api.files.list).toHaveBeenLastCalledWith({ in: 'unclassified', after: 'a' });
            expect(screen.all('tr[ll-row]')).toHaveLength(2);
            expect(screen.text()).not.toContain('Ver más');
        });

        it('should show a folder with its path, its rule and its folders', async () => {
            const screen = await open({ id: 'trips' });
            expect(api.files.list).toHaveBeenCalledWith({ folder: 'trips' });
            expect(screen.all('nav')[0].textContent).toMatch(/Ficheros.*Fotos/s);
            expect(screen.all('h1')[0].textContent).toContain('Viajes');
            expect(screen.all('header')[0].textContent).toContain('viaje');
            expect(screen.all('a[ll-folder]')).toHaveLength(0);
        });

        it('should say when the folder no longer exists', async () => {
            api.files.list.mockRejectedValue({ status: 404 });
            const screen = await open({ id: 'gone' });

            expect(screen.text()).toContain('Esta carpeta ya no existe');
            expect(screen.all('tr[ll-row]')).toHaveLength(0);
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
            const late = store.reload();
            api.files.list.mockResolvedValue({ data: [getFile('drafts')] });
            store.enter(await store.bring({ in: 'drafts' }));
            answer({ data: [getFile('root')] });
            await late;

            expect(store.files().map(({ id }) => id)).toStrictEqual(['drafts']);
        });

        it('should not change what is on the screen until the user is in the other place', async () => {
            const screen = await open();
            api.files.list.mockResolvedValue({ data: [getFile('draft')] });
            const arrival = await TestBed.inject(FilesStore).bring({ in: 'drafts' });
            await screen.settle();
            expect(screen.all('tr[ll-row]')[0].textContent).toContain('a.pdf');

            TestBed.inject(FilesStore).enter(arrival);
            await screen.settle();
            expect(screen.all('tr[ll-row]')[0].textContent).toContain('draft.pdf');
        });

        it('should have as many files as before when something changes', async () => {
            const files = Array.from({ length: 450 }, (_, index) => getFile(`f${index}`));
            const page = (from: number, count: number) => {
                const data = files.slice(from, from + count);

                return { data, next: from + count < files.length ? data.at(-1)!.id : undefined };
            };
            api.files.list.mockImplementation(async ({ after, limit = 100 } = {}) =>
                page(files.findIndex(({ id }) => id === after) + 1, limit),
            );
            await open();
            const store = TestBed.inject(FilesStore);
            await store.loadMore();
            await store.loadMore();
            expect(store.files()).toHaveLength(300);

            await store.reload();
            expect(store.files().map(({ id }) => id)).toStrictEqual(files.slice(0, 300).map(({ id }) => id));
            expect(store.more()).toBe(true);
        });
    });

    describe('trash', () => {
        it('should move a file without asking, and bring it back', async () => {
            const screen = await open();
            api.files.list.mockResolvedValue({ data: [] });
            await screen.press('Mover a la papelera a.pdf');

            expect(api.trash.add).toHaveBeenCalledWith(['a']);
            expect(screen.all('tr[ll-row]')).toHaveLength(0);
            expect(screen.text()).toContain('«a.pdf» está en la papelera');

            api.files.list.mockResolvedValue({ data: [getFile('a')] });
            await screen.press('Deshacer');
            expect(api.trash.restore).toHaveBeenCalledWith(['a']);
            expect(screen.all('tr[ll-row]')).toHaveLength(1);
        });

        it('should keep the file when it can not be moved', async () => {
            api.trash.add.mockRejectedValue(new Error('down'));
            const screen = await open();
            await screen.press('Mover a la papelera a.pdf');

            expect(screen.all('tr[ll-row]')).toHaveLength(1);
            expect(screen.text()).toContain('No se ha podido hacer');
        });

        it('should delete for ever only after asking', async () => {
            const screen = await open({ place: 'trash' });
            const confirm = vi.spyOn(TestBed.inject(LlDialog), 'confirm').mockReturnValue(of(false));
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

        it('should begin nothing for whoever can not upload, and say why', async () => {
            api.me.mockResolvedValue({ ...ADA_ME, permissions: ['use'] });
            api.files.list.mockResolvedValue({ data: [] });
            api.folders.list.mockResolvedValue({ folders: [], unclassified: 0, drafts: 0, trash: 0 });
            const screen = await open();
            expect(() => screen.button('Subir')).toThrow();
            expect(screen.text()).toContain('no te deja subir ficheros');

            // Shared with the app, or dropped before knowing it
            const upload = vi.spyOn(TestBed.inject(TransfersStore), 'upload');
            await TestBed.inject(UploadsService).drop([{ file: new File(['a'], 'a'), path: 'a' }] as never);
            await screen.settle();
            expect(upload).not.toHaveBeenCalled();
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
            expect(screen.all('app-item-picker ll-tag').map(({ textContent }) => textContent!.trim())).toStrictEqual([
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

                // The session was over for a moment: what was decided is not lost
                api.files.update.mockRejectedValueOnce({ status: 401 });
                store.prepare([transfer], { tagIds: [1] });
                await vi.advanceTimersByTimeAsync(6000);
                expect(api.files.update).toHaveBeenCalledTimes(5);

                const refuse = vi.spyOn(TestBed.inject(FeedbackService), 'refuse');
                api.files.update.mockRejectedValueOnce({ status: 400 });
                store.prepare([transfer], { tagIds: [1] });
                await vi.advanceTimersByTimeAsync(20_000);
                expect(api.files.update).toHaveBeenCalledTimes(6);
                expect(refuse).toHaveBeenCalledExactlyOnceWith('files.notPrepared', { count: 1 });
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

            expect(screen.all('tr[ll-row]')).toHaveLength(2);
        });

        describe('suggestions', () => {
            const suggested = (screen: Awaited<ReturnType<typeof open>>) =>
                screen
                    .all('.file-dialog__some ll-tag')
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
                await give(
                    screen,
                    'Subir carpeta',
                    transfers.map(({ file }) => file as File),
                );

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

                screen.all('.file-dialog__some .ll-tag__remove')[1].click();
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
                screen.all('.file-dialog__option ll-slide-toggle [role=switch]')[0].click();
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
                    'Roma',
                    '2024',
                    // Only the one that failed
                    'Fotos',
                ]);
            });

            it('should show many folders as a tree, and tag all of them', async () => {
                const screen = await open();
                const transfers = Array.from({ length: 40 }, (_, index) =>
                    getTransfer(`${index}.mp3`, { path: `Musica/Disco ${index + 1}` }),
                );
                vi.spyOn(TestBed.inject(TransfersStore), 'upload').mockReturnValue(transfers);
                await give(
                    screen,
                    'Subir carpeta',
                    transfers.map(({ file }) => file as File),
                );
                const rows = screen.all('.file-dialog__tree li');
                expect(rows).toHaveLength(41);
                expect(rows[0].textContent).toContain('Musica');
                expect(rows[40].style.getPropertyValue('--depth')).toBe('1');
                expect(screen.text()).toContain('las mismas 41 carpetas');
                // Gray until they are in a folder, and then all of them have the same color
                const colors = () => new Set(screen.all('.file-dialog__tree ll-tag').map(({ className }) => className));
                const [before] = colors();
                expect(before).toContain('gray');

                screen.all('.file-dialog__option input[type=checkbox]')[0].click();
                await screen.settle();
                expect(colors().size).toBe(1);
                expect(colors()).not.toContain(before);
                await screen.press('Guardar');
                await vi.waitFor(() => expect(screen.all('app-file-dialog')).toHaveLength(0));
                expect(api.folders.create).toHaveBeenCalledTimes(41);
                expect(api.folders.create.mock.lastCall![0]).toMatchObject({ name: 'Disco 40', parentId: 'Musica' });
                expect(new Set(transfers.map(({ plan }) => plan!.tagIds.length))).toStrictEqual(new Set([3]));
            });

            it('should tag with the rest what had arrived before and nobody prepared', async () => {
                const screen = await open();
                const [old, fresh] = ['old.mp3', 'new.mp3'].map((name) =>
                    Object.defineProperty(new File(['a'], name, { lastModified: 1000 }), 'webkitRelativePath', {
                        value: `Musica/${name}`,
                    }),
                );
                const transfer = getTransfer('new.mp3', { path: 'Musica' });
                const draft = { path: 'Musica', name: 'old.mp3', size: 1, ready: false };
                vi.spyOn(TestBed.inject(TransfersStore), 'upload').mockReturnValue([transfer]);
                api.uploads.known.mockResolvedValue([0]);
                api.files.list.mockImplementation(async ({ after } = {}) =>
                    after
                        ? { data: [getFile('draft', { ...draft, modifiedAt: '1970-01-01T00:00:01.000Z' })] }
                        : { data: [getFile('another', draft)], next: 'another' },
                );
                await give(screen, 'Subir carpeta', [old, fresh]);
                expect(screen.text()).toContain('Preparar 2 ficheros');
                await screen.press('Guardar');

                expect(api.files.update).toHaveBeenCalledExactlyOnceWith({
                    ids: ['draft'],
                    addTags: [10, 11],
                    removeTags: [],
                });
                expect(transfer.plan).toStrictEqual({ tagIds: [10, 11] });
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
            await choose(screen, 'new.jpg');
            api.uploads.known.mockResolvedValue([1]);
            api.files.list.mockResolvedValue({ data: [] });
            await screen.press('Más tarde');
            const store = TestBed.inject(TransfersStore);
            const upload = vi.mocked(store.upload);
            const names = ['new.jpg', 'old.jpg', 'Thumbs.db'];
            const files = names.map((name) =>
                Object.defineProperty(new File(['a'], name), 'webkitRelativePath', { value: `Fotos/${name}` }),
            );
            await give(screen, 'Subir carpeta', files);
            expect(upload.mock.lastCall![0]).toStrictEqual([{ file: files[0], path: 'Fotos' }]);
            await screen.press('Más tarde');
            const uploads = TestBed.inject(UploadsService);
            expect(uploads.repeated()!.files).toHaveLength(1);

            uploads.again();
            expect(upload.mock.lastCall![0]).toStrictEqual([{ file: files[1], path: 'Fotos' }]);
            expect(uploads.repeated()).toBeUndefined();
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

        it('should download', async () => {
            const screen = await open();
            const download = vi.spyOn(TestBed.inject(TransfersStore), 'download').mockReturnValue(true);
            await screen.press('Descargar a.pdf');

            expect(download).toHaveBeenCalledWith(getFile('a', { tagIds: [2] }));
            expect(screen.text()).toContain('Descargando «a.pdf»');
        });

        it('should say in the button how the download goes', async () => {
            const state = signal<ReturnType<TransfersStore['downloadOf']>>(undefined);
            const download = vi.spyOn(TransfersStore.prototype, 'download').mockReturnValue(false);
            const ask = vi.spyOn(TransfersStore.prototype, 'downloadOf').mockImplementation(() => state());
            const screen = await open();
            const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
            const show = async (status: ITransferItem['status'], bytes = 0) => {
                state.set({ status, bytes, size: 200 } as ITransferItem);
                await screen.settle();
            };

            await show('waiting');
            expect(screen.button('Descargando a.pdf: 0 %').ariaBusy).toBe('true');

            await show('working', 100);
            const moving = screen.button('Descargando a.pdf: 50 %');
            expect(moving.ariaBusy).toBeNull();
            expect(moving.style.getPropertyValue('--ll-line')).toBe('0.5');
            await screen.press('Descargando a.pdf');
            expect(screen.all('ll-simple-snack-bar')).toHaveLength(0);

            await show('paused', 100);
            download.mockReturnValue(true);
            await screen.press('Continuar la descarga de a.pdf');
            expect(download).toHaveBeenCalledTimes(2);

            await show('choosing');
            navigate.mockClear();
            await screen.press('Elegir cómo guardar a.pdf');
            expect(navigate).toHaveBeenCalledWith(['/transfers']);
            expect(download).toHaveBeenCalledTimes(2);

            state.set('ended');
            await screen.settle();
            expect(screen.button('Descargado: a.pdf').textContent).toContain('check');
            ask.mockRestore();
            download.mockRestore();
        });
    });

    describe('editor', () => {
        it('should change a file, and say which folders it leaves', async () => {
            api.files.list.mockResolvedValue({ data: [getFile('a', { tagIds: [1, 2], description: 'Una tarde' })] });
            const screen = await open({ id: 'photos' });
            await screen.press('a.pdf');
            await screen.press('Editar');
            expect(screen.field('Descripción').value).toBe('Una tarde');

            screen.all('app-item-picker .ll-tag__remove')[1].click();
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
            screen.all('app-item-picker .ll-tag__remove')[0].click();
            await screen.settle();
            screen.all('.file-dialog__some .ll-tag__remove')[0].click();
            await screen.settle();
            await screen.press('Guardar');

            expect(api.files.update).toHaveBeenCalledWith({ ids: ['a', 'b'], addTags: [], removeTags: [1, 3] });
        });

        it('should create the tag that is not there, and keep what is written when it fails', async () => {
            api.tags.create.mockResolvedValue({ id: 9, name: 'playa', hue: 'blue', files: 0 });
            api.files.update.mockRejectedValue(new Error('down'));
            const screen = await open();
            await screen.press('a.pdf');
            await screen.press('Editar');
            await screen.pick('Etiquetas', 'playa');
            expect(api.tags.create).toHaveBeenCalledWith({ name: 'playa' });

            await screen.press('Guardar');
            expect(api.files.update.mock.lastCall![0]).toMatchObject({ addTags: [9] });
            expect(screen.all('app-file-dialog ll-alert')).toHaveLength(1);
            expect(screen.all('app-item-picker ll-tag')).toHaveLength(2);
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
            expect(screen.all('ll-option').map(({ textContent }) => textContent!.trim())).toStrictEqual([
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
            const confirm = vi.spyOn(TestBed.inject(LlDialog), 'confirm').mockReturnValue(of(true));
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
            expect(screen.all('a[ll-folder]')).toHaveLength(1);
            expect(screen.all('tr[ll-row]')).toHaveLength(1);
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

        it('should go through the list without closing, and give the focus back', async () => {
            api.files.list.mockResolvedValue({ data: [file, getFile('b'), getFile('c', { ready: false })] });
            const screen = await open();
            const name = () => screen.all('app-file-details h2')[0]?.textContent;
            const key = async (one: string) => {
                document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: one, bubbles: true }));
                await screen.settle();
            };
            HTMLElement.prototype.scrollIntoView = vi.fn();
            await key('ArrowDown');
            expect(name()).toBeUndefined();

            await screen.press('a.pdf');
            expect(document.activeElement).toBe(screen.all('app-file-details')[0]);
            expect(screen.all('.ll-row--selected')).toHaveLength(1);
            await key('ArrowDown');
            expect(name()).toBe('b.pdf');
            expect(TestBed.inject(Router).url).toBe('/?file=b');
            // What is left to prepare has nothing to see
            await key('ArrowDown');
            expect(name()).toBe('b.pdf');
            await screen.press('Fichero anterior');
            expect(name()).toBe('a.pdf');

            await key('Escape');
            expect(name()).toBeUndefined();
            expect(document.activeElement!.textContent).toContain('a.pdf');
        });

        it('should open the one of the address, and close it when it goes to the trash', async () => {
            const screen = await open({ file: 'a' });
            expect(screen.all('app-file-details')).toHaveLength(1);

            api.files.list.mockResolvedValue({ data: [] });
            await screen.press('A la papelera');
            expect(api.trash.add).toHaveBeenCalledWith(['a']);
            expect(screen.all('app-file-details')).toHaveLength(0);
        });

        it('should take the location out only after asking', async () => {
            api.files.removeLocation.mockResolvedValue();
            const screen = await open();
            const confirm = vi.spyOn(TestBed.inject(LlDialog), 'confirm').mockReturnValue(of(false));
            await screen.press('a.pdf');
            await screen.press('Quitar la ubicación');
            expect(api.files.removeLocation).not.toHaveBeenCalled();

            confirm.mockReturnValue(of(true));
            api.files.list.mockResolvedValue({ data: [{ ...file, hasLocation: false }] });
            await screen.press('Quitar la ubicación');
            expect(api.files.removeLocation).toHaveBeenCalledWith('a');
            expect(screen.text()).not.toContain('Guarda la ubicación');
        });

        it('should download it', async () => {
            const screen = await open();
            const download = vi.spyOn(TestBed.inject(TransfersStore), 'download').mockReturnValue(true);
            await screen.press('a.pdf');
            screen
                .all('app-file-details button')
                .find(({ textContent }) => textContent!.includes('Descargar'))!
                .click();

            expect(download).toHaveBeenCalledWith(file);
        });
    });
});
