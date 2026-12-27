import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';

import { ADA_ME, getApi } from '@mocks/api.mock';
import { provideAppTesting } from '@mocks/app-testing.mock';
import { INSTALLERS } from '@mocks/installers.mock';
import { getScreen } from '@mocks/screen.mock';

import { Download, Upload, VitralFile } from '@package';

import { InstallersStore } from '@common/stores/installers.store';
import { SessionStore } from '@common/stores/session.store';

import { LlTheme } from '@litline/design/core';
import { LlDialog } from '@litline/design/dialog';

import { NativeApp } from '../../../transfer/app/native-app.class';
import { IConnection } from '../../../transfer/browser/connection.interface';
import { ConnectionBlockedError } from '../../../transfer/browser/errors';
import { IDownloadRecord, IUploadRecord } from '../../../transfer/browser/memory/memory-record.type';
import { TransferMemory } from '../../../transfer/browser/memory/transfer-memory.class';
import { RtcConnection } from '../../../transfer/browser/rtc-connection.class';
import { PrivateStore } from '../../../transfer/browser/stores/private-store.class';
import { UploadTransfer } from '../../../transfer/browser/upload-transfer.class';

import { FilesStore } from '../files/files.store';
import { UploadsService } from '../files/uploads.service';

import { Transfers } from './transfers';
import { TransfersStore } from './transfers.store';

const upload = (id: string) => ({ id, token: 'token', partSize: 10, parts: [] as number[] }) as unknown as Upload;

const toSource = (file: File, path = '') => ({ file, path });

describe('Transfers', () => {
    const api = getApi();
    let store: TransfersStore;
    /** What the connections wait for */
    let gate: Promise<void> | undefined;
    const put = vi.fn();
    const get = vi.fn();

    const render = async () => {
        const fixture = TestBed.createComponent(Transfers);
        const element = fixture.nativeElement as HTMLElement;
        const stable = async () => {
            fixture.detectChanges();
            await fixture.whenStable();
        };
        await stable();

        return {
            element,
            stable,
            press: async (text: string) => {
                [...element.querySelectorAll('button')]
                    .find((button) => (button.ariaLabel ?? button.textContent!).includes(text))!
                    .click();
                await stable();
            },
        };
    };

    beforeEach(() => {
        gate = undefined;
        put.mockImplementation(async ({ onBytes }, data) => {
            await gate;
            onBytes(data.length);
        });
        get.mockImplementation(async (_request, length) => {
            await gate;
            return new Uint8Array(length);
        });
        vi.spyOn(RtcConnection, 'open').mockImplementation(async () => {
            return { get, put, close: () => {}, roundTrip: async () => undefined } as unknown as RtcConnection;
        });
        api.connections.settings.mockResolvedValue({ available: true, stunUrls: [] });
        api.uploads.create.mockImplementation(async ({ name }) => upload(name));
        api.uploads.complete.mockImplementation(async (id) => ({ id, name: id }) as VitralFile);
        api.uploads.cancel.mockResolvedValue();
        api.uploads.list.mockResolvedValue([]);
        TestBed.configureTestingModule({ providers: provideAppTesting(api) });
        store = TestBed.inject(TransfersStore);
    });
    afterEach(() => vi.restoreAllMocks());

    it('should upload many files a few at a time, and leave the list clean', async () => {
        const uploaded: string[] = [];
        let now = 0;
        let most = 0;
        api.uploads.create.mockImplementation(async ({ name }) => {
            most = Math.max(most, ++now);
            return upload(name);
        });
        store.uploaded.subscribe(({ id }) => {
            now--;
            uploaded.push(id);
        });
        store.upload(Array.from({ length: 8 }, (_, index) => toSource(new File(['content'], `${index}`))));
        expect(store.items()).toHaveLength(8);
        expect(store.running()).toBe(true);

        await vi.waitFor(() => expect(uploaded).toHaveLength(8));
        expect(most).toBe(3);
        await vi.waitFor(() => expect(store.items()).toHaveLength(0));
        expect(store.running()).toBe(false);
    });

    it('should offer the app where a browser can not connect', async () => {
        api.installers.mockResolvedValue(INSTALLERS);
        await TestBed.inject(InstallersStore).load();
        vi.mocked(RtcConnection.open).mockRejectedValue(new ConnectionBlockedError());
        const { element, stable } = await render();
        const link = () => element.querySelector('ll-alert a');
        store.upload([toSource(new File(['a'], 'a.txt'))]);
        await stable();
        expect(link()).toBeNull();

        vi.spyOn(store, 'state').mockReturnValue('blocked');
        const blocked = await render();
        expect(blocked.element.querySelector('ll-alert a')!.getAttribute('href')).toBe('/settings');
    });

    describe('in the app', () => {
        const ids = { id: 'd1', name: 'a.txt' };
        const finish = vi.fn();
        const native = (method: keyof NativeApp) => vi.mocked(NativeApp.prototype[method] as () => unknown);

        beforeEach(() => {
            vi.stubGlobal('isTauri', true);
            vi.spyOn(NativeApp.prototype, 'open').mockResolvedValue({
                saveFile: async ({ onBytes }: { onBytes(bytes: number): void }) => onBytes(1),
                close: () => {},
                roundTrip: async () => undefined,
            } as unknown as IConnection);
            vi.spyOn(NativeApp.prototype, 'createStore').mockImplementation(async function (this: NativeApp) {
                finish.mockImplementation(async () => this.onSaved('d1', 'a.txt'));

                return { id: 'd1', finish, discard: async () => {}, write: async () => {} };
            });
            vi.spyOn(NativeApp.prototype, 'openAgain').mockResolvedValue([]);
            vi.spyOn(NativeApp.prototype, 'clean').mockResolvedValue();
            vi.spyOn(NativeApp.prototype, 'onDrop').mockResolvedValue();
            vi.spyOn(NativeApp.prototype, 'follow').mockReturnValue();
            vi.spyOn(NativeApp.prototype, 'arrived').mockReturnValue();
            api.files.download.mockResolvedValue({
                token: 'token',
                partSize: 10,
                file: { hasLocation: false },
            } as unknown as Download);
        });
        afterEach(() => vi.unstubAllGlobals());

        it('should save the downloads in their folder, and tell it', async () => {
            const saved = vi.fn();
            store.saved.subscribe(saved);
            store.download({ id: 'a', name: 'a.txt', size: 5, hasLocation: false } as VitralFile);

            await vi.waitFor(() => expect(saved).toHaveBeenCalledWith(ids));
            expect(native('createStore')).toHaveBeenCalledWith('a.txt', 5);
            expect(RtcConnection.open).not.toHaveBeenCalled();
            await vi.waitFor(() => expect(store.items()).toHaveLength(0));
            const reveal = vi.spyOn(NativeApp.prototype, 'reveal').mockResolvedValue();
            await (await render()).press('Abrir carpeta: a.txt');
            await vi.waitFor(() => expect(reveal).toHaveBeenCalledWith('d1'));
            // Only phones stop what is not seen
            expect(native('follow')).not.toHaveBeenCalled();
        });

        it('should tell a phone how they go, and let it turn the screen off', async () => {
            const request = vi.fn();
            vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 (Linux; Android 16)', wakeLock: { request } });
            store.download({ id: 'a', name: 'a.txt', size: 5, hasLocation: false } as VitralFile);

            await vi.waitFor(() => expect(store.items()).toHaveLength(0));
            expect(vi.mocked(NativeApp.prototype.arrived)).toHaveBeenCalledWith(expect.objectContaining({ name: 'a.txt' }));
            await vi.waitFor(() => expect(vi.mocked(NativeApp.prototype.follow)).toHaveBeenCalledWith([]));
            expect(request).not.toHaveBeenCalled();
        });

        it('should give its colours to the bars of a phone', async () => {
            const paint = vi.spyOn(NativeApp.prototype, 'paint').mockReturnValue();
            vi.stubGlobal('navigator', { userAgent: 'Android' });
            store.init();
            TestBed.inject(LlTheme).setMode('dark');

            await vi.waitFor(() => expect(paint).toHaveBeenLastCalledWith(true));
            TestBed.inject(LlTheme).setMode('light');
            await vi.waitFor(() => expect(paint).toHaveBeenLastCalledWith(false));
        });

        it('should say when it goes through a relay', async () => {
            vi.spyOn(store, 'state').mockReturnValue('working');
            const { element, stable } = await render();
            const app = (await store.app)!;

            app.onDirect(false);
            await stable();
            expect(element.textContent).toContain('Va por un intermediario');
            app.onDirect(true);
            await stable();
            expect(element.textContent).not.toContain('Va por un intermediario');
        });

        it('should find again what another visit left, and forget the rest', async () => {
            const entry = { path: '', name: 'a', size: 1, modifiedAt: 5 };
            const handles = [{ root: 'r1' }];
            const record: IUploadRecord = { id: 'r', kind: 'upload', user: 'ada', at: 1, handles, entries: [entry] };
            vi.spyOn(TransferMemory.prototype, 'take').mockResolvedValue([record]);
            vi.spyOn(TransferMemory.prototype, 'all').mockResolvedValue([record]);
            api.me.mockResolvedValue(ADA_ME);
            await TestBed.inject(SessionStore).load();
            store.init();

            await vi.waitFor(() => expect(native('clean')).toHaveBeenCalledWith(['r', 'r1']));
            const shared = { files: [], handles: [] };
            await vi.waitFor(() => expect(native('onDrop')).toHaveBeenCalled());
            vi.mocked(NativeApp.prototype.onDrop).mock.lastCall![0](shared);
            expect(store.given()).toBe(shared);
            await expect(store.goOn(record)).resolves.toBe(1);
            expect(native('openAgain')).toHaveBeenCalledWith(handles);

            await store.leave();
            expect(native('clean')).toHaveBeenLastCalledWith([]);
        });
    });

    it('should pause, go on and cancel from its card', async () => {
        let open = () => {};
        gate = new Promise((resolve) => (open = resolve));
        store.upload([toSource(new File(['a'.repeat(25)], 'a.txt'))]);
        await vi.waitFor(() => expect(store.items()[0].active).toHaveLength(3));
        const { element, press } = await render();
        expect(element.textContent).toContain('Subiendo');
        expect(element.textContent).toContain('0 B de 25 B');

        await press('Pausar');
        // Without moving it takes one line
        expect(element.querySelector('app-transfer-card')).toBeNull();
        expect(element.textContent).toContain('Subida en pausa');
        await press('Continuar: a.txt');
        await vi.waitFor(() => expect(store.items()[0].status).toBe('working'));

        await press('Cancelar');
        expect(api.uploads.cancel).toHaveBeenCalledWith('a.txt');
        expect(element.querySelector('app-transfer-card')).toBeNull();
        open();
    });

    it('should explain why it failed, and try again', async () => {
        api.uploads.create.mockRejectedValueOnce({ status: 409, code: 'QUOTA_EXCEEDED' });
        store.upload([toSource(new File(['a'], 'a.txt'))]);
        await vi.waitFor(() => expect(store.items()[0].status).toBe('failed'));
        const { element, press } = await render();
        expect(element.textContent).toContain('No cabe en tu espacio');

        await press('Reintentar');
        await vi.waitFor(() => expect(store.items()).toHaveLength(0));
    });

    describe('many at once', () => {
        const isMoving = ({ status }: { status: string }) => status === 'working';

        beforeEach(async () => {
            api.me.mockResolvedValue(ADA_ME);
            vi.spyOn(TransferMemory.prototype, 'save').mockResolvedValue();
            vi.spyOn(TransferMemory.prototype, 'delete').mockResolvedValue();
            await TestBed.inject(SessionStore).load();
        });

        /** Four discs of three songs */
        const choose = () =>
            store.upload(
                Array.from({ length: 12 }, (_, index) =>
                    toSource(new File(['ab'], `${index}.mp3`), `Musica/Capaz/Disco ${Math.floor(index / 3)}`),
                ),
            );

        it('should be only one thing, by folders, and one line when it is over', async () => {
            let open = () => {};
            gate = new Promise((resolve) => (open = resolve));
            choose();
            await vi.waitFor(() => expect(store.items().filter(isMoving)).toHaveLength(3));
            const { element, stable } = await render();

            expect(element.querySelectorAll('app-transfer-batch')).toHaveLength(1);
            expect(element.querySelectorAll('app-transfer-card, app-transfer-row')).toHaveLength(0);
            expect(element.querySelectorAll('.ll-part')).toHaveLength(4);
            expect(element.querySelectorAll('.ll-part--active')).toHaveLength(1);
            const text = element.textContent!.replace(/\s+/g, ' ');
            expect(text).toContain('0 de 12 ficheros');
            expect(text).toMatch(/Ahora ?Disco 0 ?0 de 3 ?Capaz/);
            expect(text).toMatch(/A continuación ?Disco 1 ?3 ficheros/);
            // The group already says it
            expect(text).not.toContain('12 sin terminar');

            open();
            await vi.waitFor(() => expect(store.items()).toHaveLength(0));
            await stable();
            expect(store.many()).toHaveLength(0);
            expect(store.history()).toMatchObject([{ name: 'Musica', count: 12, size: 24 }]);
            expect(element.querySelector('.transfers__ended')!.textContent).toMatch(/Musica\s+·\s+12 ficheros/);
        });

        it('should pause, go on and cancel all of them, and keep what had arrived', async () => {
            let left = 3;
            put.mockImplementation(async ({ onBytes }, data) => {
                if (left-- <= 0) {
                    await new Promise(() => {});
                }

                onBytes(data.length);
            });
            choose();
            await vi.waitFor(() => {
                expect(store.many()[0].done).toBe(3);
                expect(store.items().filter(isMoving)).toHaveLength(3);
            });
            const { element, press, stable } = await render();

            await press('Pausar');
            expect(store.many()[0]).toMatchObject({ live: false, paused: true, speed: 0 });
            await press('Continuar');
            expect(store.many()[0].live).toBe(true);

            const confirm = vi.spyOn(TestBed.inject(LlDialog), 'confirm').mockReturnValue(of(false));
            await press('Cancelar');
            expect(store.many()).toHaveLength(1);
            confirm.mockReturnValue(of(true));
            await press('Cancelar');
            await vi.waitFor(() => expect(store.items()).toHaveLength(0));
            await stable();
            expect(store.history()).toMatchObject([{ name: 'Musica', count: 3 }]);
            expect(element.querySelector('app-transfer-batch')).toBeNull();
            // They are not from another device, although a list of before still has them
            const cancelled = api.uploads.cancel.mock.calls.flat();
            expect(cancelled.length).toBeGreaterThan(0);
            expect(store.uploadIds()).toEqual(expect.arrayContaining(cancelled));
        });

        it('should say what failed while the rest goes on, and try only that again', async () => {
            api.uploads.create.mockImplementation(async ({ name }) => {
                if (name === '1.mp3') {
                    throw { status: 409, code: 'QUOTA_EXCEEDED' };
                }

                return upload(name);
            });
            choose();
            await vi.waitFor(() => expect(store.items()).toHaveLength(1));
            const { element, press } = await render();
            expect(element.textContent).toContain('No se han podido subir: 1');
            expect(element.textContent).toContain('No cabe en tu espacio');
            expect(store.many()[0]).toMatchObject({ live: false, paused: false, done: 11 });

            api.uploads.create.mockImplementation(async ({ name }) => upload(name));
            await press('Reintentar');
            await vi.waitFor(() => expect(store.history()).toMatchObject([{ name: 'Musica', count: 12 }]));
        });
    });

    it('should say what is wrong with the network', async () => {
        vi.mocked(RtcConnection.open).mockRejectedValue(new TypeError('fetch failed'));
        store.upload([toSource(new File(['a'], 'a.txt'))]);
        await vi.waitFor(() => expect(store.state()).toBe('offline'));
        const { element } = await render();

        expect(element.textContent).toContain('No hay conexión');
        await store.cancel(store.items()[0].id);
    });

    it('should not keep the last speed when nothing arrives', async () => {
        let sent = false;
        put.mockImplementation(async ({ onBytes }) => {
            if (!sent) {
                sent = true;
                await new Promise((resolve) => setTimeout(resolve, 1100));
                onBytes(10_000);
            }
            await new Promise(() => {});
        });
        api.uploads.create.mockResolvedValue({ ...upload('slow'), partSize: 50_000 });
        store.upload([toSource(new File(['a'.repeat(100_000)], 'slow'))]);

        await vi.waitFor(() => expect(store.items()[0].speed).toBeGreaterThan(0), 3000);
        await vi.waitFor(() => expect(store.items()[0].speed).toBe(0), 15_000);
        await store.cancel(store.items()[0].id);
    }, 20_000);

    it('should show only the first ones when there are many', async () => {
        gate = new Promise(() => {});
        store.upload(Array.from({ length: 60 }, (_, index) => toSource(new File(['a'], `${index}`))));
        await vi.waitFor(() => expect(store.items().filter(({ status }) => status === 'working')).toHaveLength(3));
        const { element } = await render();

        expect(element.querySelectorAll('app-transfer-card')).toHaveLength(3);
        expect(element.querySelectorAll('app-transfer-row')).toHaveLength(50);
        expect(element.textContent).toContain('Y 7 más');
        await Promise.all(store.items().map(({ id }) => store.cancel(id)));
    });

    it('should stop everything, and go on a few at a time', async () => {
        let open = () => {};
        gate = new Promise((resolve) => (open = resolve));
        store.upload(Array.from({ length: 6 }, (_, index) => toSource(new File(['ab'], `${index}`))));
        await vi.waitFor(() => expect(store.items().filter(({ status }) => status === 'working')).toHaveLength(3));
        const { element, stable, press } = await render();
        expect(element.textContent).toContain('6 sin terminar');
        expect(element.textContent).toContain('0 B de 12 B');

        await press('Pausar todo');
        expect(new Set(store.items().map(({ status }) => status))).toStrictEqual(new Set(['paused']));
        expect(store.running()).toBe(false);

        await press('Continuar todo');
        expect(store.items().some(({ status }) => status === 'paused')).toBe(false);
        open();
        await vi.waitFor(() => expect(store.items()).toHaveLength(0));

        // What has ended stays until it is cleaned
        await stable();
        expect(element.querySelectorAll('.transfers__ended')).toHaveLength(6);
        expect(store.summary()).toBeUndefined();
        await press('Limpiar');
        expect(element.textContent).toContain('Nada en marcha');
    });

    it('should count what has already ended in the total', async () => {
        let open = () => {};
        put.mockImplementation(async ({ onBytes }, data) => {
            if (data.length === 30) {
                await new Promise<void>((resolve) => (open = resolve));
            }

            onBytes(data.length);
        });
        api.uploads.create.mockImplementation(async ({ name }) => ({ ...upload(name), partSize: 100 }));
        store.upload([toSource(new File(['a'.repeat(10)], 'a')), toSource(new File(['b'.repeat(30)], 'b'))]);
        await vi.waitFor(() => expect(store.items()).toHaveLength(1));

        expect(store.summary()).toMatchObject({ count: 1, bytes: 10, total: 40, percent: 25 });
        open();
        await vi.waitFor(() => expect(store.summary()).toBeUndefined());
    });

    it('should wait for a decision about the location, while the ones behind go up', async () => {
        const located = toSource(new File(['a'], 'located.jpg'));
        vi.spyOn(UploadTransfer.prototype, 'undecided', 'get').mockImplementation(function (this: UploadTransfer) {
            return this.name === 'located.jpg' && this.removeLocation === undefined;
        });
        const uploaded: string[] = [];
        store.uploaded.subscribe(({ id }) => uploaded.push(id));
        const [waiting, other] = store.upload([located, toSource(new File(['a'], 'b'))]);
        await vi.waitFor(() => expect(uploaded).toStrictEqual(['b']));
        expect(store.items()).toHaveLength(1);

        store.decide([waiting, other], true);
        await vi.waitFor(() => expect(uploaded).toStrictEqual(['b', 'located.jpg']));
        // The first decision is the good one
        store.decide([waiting], false);
        expect(waiting.removeLocation).toBe(true);
    });

    it('should try to upload also what could not be looked at', async () => {
        vi.spyOn(UploadTransfer.prototype, 'read').mockRejectedValue(new Error('It is not there'));
        vi.spyOn(UploadTransfer.prototype, 'looked', 'get').mockReturnValue(true);
        store.upload([toSource(new File(['a'], 'a'))]);

        await vi.waitFor(() => expect(store.items()[0]).toMatchObject({ status: 'failed', failure: 'UNKNOWN' }));
        await store.cancel(store.items()[0].id);
    });

    it('should know what is already in Vitral, or going up', async () => {
        const files = Array.from({ length: 150 }, (_, index) => toSource(new File(['a'], `${index}`), 'Fotos'));
        api.uploads.known.mockResolvedValueOnce([0, 5]).mockResolvedValueOnce([1]);
        const { fresh, known } = await store.divide(files);
        expect(known.map(({ file }) => file.name)).toStrictEqual(['0', '5', '101']);
        expect(fresh).toHaveLength(147);
        expect(api.uploads.known.mock.calls.map(([some]) => some.length)).toStrictEqual([100, 50]);

        api.uploads.known.mockRejectedValueOnce({ status: 503 });
        await expect(store.divide(files)).resolves.toMatchObject({ known: [] });

        gate = new Promise(() => {});
        const [{ id }] = store.upload([files[0]]);
        expect(store.withoutRunning(files)).toHaveLength(149);
        await store.cancel(id);
    });

    describe('halfway', () => {
        const entry = { path: 'Fotos', name: 'a.jpg', size: 1, modifiedAt: 5 };
        const half = {
            id: 'half',
            name: 'half.mkv',
            originalName: 'half.mkv',
            path: '',
            size: 1,
            modifiedAt: '2026-01-01T00:00:00.000Z',
        } as Upload;

        beforeEach(async () => {
            api.me.mockResolvedValue(ADA_ME);
            vi.spyOn(TransferMemory.prototype, 'all').mockResolvedValue([]);
            await TestBed.inject(SessionStore).load();
        });
        afterEach(() => document.body.replaceChildren());

        const show = async () => {
            const fixture = TestBed.createComponent(Transfers);
            document.body.append(fixture.nativeElement);
            await fixture.whenStable();

            return getScreen(fixture);
        };

        it('should offer to go on with what another visit left, or to forget it', async () => {
            api.uploads.list.mockResolvedValue([half]);
            const screen = await show();
            await screen.settle();
            expect(screen.text()).toContain('half.mkv');

            await screen.press('Descartar');
            expect(api.uploads.cancel).toHaveBeenCalledWith('half');
            expect(screen.text()).not.toContain('half.mkv');
        });

        it('should say only once what to do with all of them', async () => {
            api.uploads.list.mockResolvedValue([half, { ...half, id: 'other', name: 'other.mkv' }]);
            const screen = await show();
            await screen.settle();

            expect(screen.text()).toMatch(/half\.mkv.*other\.mkv/);
            expect(screen.text().match(/Elige otra vez lo mismo/g)).toHaveLength(1);
        });

        it('should not offer what is going up from another device, and follow it', async () => {
            const other = { ...half, moving: true, size: 40, partSize: 10, parts: [0] };
            api.uploads.list.mockResolvedValue([other]);
            const files = TestBed.inject(FilesStore);
            const screen = await show();
            await screen.settle();
            expect(screen.text()).toMatch(/En otro dispositivo.*half\.mkv ?25 %/);
            expect(screen.text()).not.toContain('A medias');
            expect(screen.text()).not.toContain('Descartar');
            expect(files.unfinished()).toHaveLength(0);

            // It stopped there
            api.uploads.list.mockResolvedValue([{ ...other, moving: false }]);
            await vi.waitFor(() => expect(files.unfinished()).toHaveLength(1), 7000);
            await screen.settle();
            expect(screen.text()).toContain('A medias');
        }, 10_000);

        it.each([
            // Chrome: without choosing anything
            ['reading them again', [{} as FileSystemHandle]],
            ['with the same folder', []],
        ])('should go on with what this browser remembers, %s', async (_, handles) => {
            const record: IUploadRecord = { id: 'r', kind: 'upload', user: 'ada', at: 0, handles, entries: [entry, entry] };
            vi.spyOn(TransferMemory.prototype, 'take').mockResolvedValue([record]);
            const goOn = vi.spyOn(store, 'goOn').mockResolvedValue(1);
            const discard = vi.spyOn(store, 'discard').mockResolvedValue();
            const screen = await show();

            store.init();
            await screen.settle();
            expect(screen.text()).toMatch(/A medias ?Se cerró la página antes de terminar\. .* a\.jpg y 1 más/);

            if (handles.length) {
                await screen.press('Seguir');
                expect(goOn).toHaveBeenLastCalledWith(record, undefined, new Set());
            } else {
                await screen.press('Elegir');
                const [input] = screen.all<HTMLInputElement>('input[type=file]');
                expect(input.webkitdirectory).toBe(true);
                const file = new File(['a'], 'a.jpg');
                Object.defineProperty(file, 'webkitRelativePath', { value: 'Fotos/a.jpg' });
                Object.defineProperty(input, 'files', { value: [file] });
                input.dispatchEvent(new Event('change'));
                await screen.settle();
                // What is chosen is only for that
                expect(goOn).toHaveBeenLastCalledWith(record, [{ file, path: 'Fotos' }], new Set());
            }

            expect(screen.text()).toContain('No se han encontrado, o han cambiado: 1');
            await screen.press('Descartar');
            expect(discard).toHaveBeenCalledWith(record, []);
        });

        it('should forget what was going on when nothing is chosen', async () => {
            const record: IUploadRecord = { id: 'r', kind: 'upload', user: 'ada', at: 0, handles: [], entries: [entry] };
            const uploads = TestBed.inject(UploadsService);
            const goOn = vi.spyOn(store, 'goOn');
            await uploads.goOn(record);
            document.querySelector('input[type=file]')!.dispatchEvent(new Event('cancel'));
            expect(document.querySelector('input[type=file]')).toBeNull();

            vi.spyOn(store, 'upload').mockReturnValue([]);
            await uploads.drop([{ file: new File(['a'], 'b.jpg'), path: 'b.jpg' }]);
            expect(goOn).not.toHaveBeenCalled();
            expect(store.upload).toHaveBeenCalled();
            TestBed.inject(LlDialog).closeAll();
        });

        it('should not ask for a file until it is known that it is not remembered', async () => {
            api.uploads.list.mockResolvedValue([half]);
            let remember: (records: IUploadRecord[]) => void = () => {};
            vi.spyOn(TransferMemory.prototype, 'take').mockReturnValue(new Promise((resolve) => (remember = resolve)));
            store.init();
            const screen = await show();
            await screen.settle();
            expect(screen.text()).not.toContain('A medias');

            remember([]);
            await screen.settle();
            expect(screen.text()).toContain('A medias');
        });
    });

    describe('memory', () => {
        const all = vi.fn<TransferMemory['all']>();
        const take = vi.fn<TransferMemory['take']>();
        const save = vi.fn<TransferMemory['save']>();
        const forget = vi.fn<TransferMemory['delete']>();
        const file = new File(['content'], 'a.txt', { lastModified: 5 });
        const entry = { path: 'Fotos', name: 'a.txt', size: 7, modifiedAt: 5 };
        const record: IUploadRecord = { id: 'r', kind: 'upload', user: 'ada', at: 1, handles: [], entries: [entry] };
        const video = { id: 'file', name: 'big.mkv', size: 25 } as VitralFile;
        const download: IDownloadRecord = { id: 'd', kind: 'download', user: 'ada', at: 1, file: video, partSize: 10, done: [0] };

        beforeEach(async () => {
            all.mockResolvedValue([record, download, { ...record, id: 'bob', user: 'bob' }]);
            take.mockResolvedValue([record, download]);
            save.mockResolvedValue();
            forget.mockResolvedValue();
            vi.spyOn(TransferMemory.prototype, 'all').mockImplementation(all);
            vi.spyOn(TransferMemory.prototype, 'take').mockImplementation(take);
            vi.spyOn(TransferMemory.prototype, 'save').mockImplementation(save);
            vi.spyOn(TransferMemory.prototype, 'delete').mockImplementation(forget);
            vi.spyOn(PrivateStore, 'clean').mockResolvedValue();
            vi.spyOn(PrivateStore, 'remove').mockResolvedValue();
            api.me.mockResolvedValue(ADA_ME);
            await TestBed.inject(SessionStore).load();
        });

        it('should write what is left of what was chosen, with what was decided', async () => {
            gate = new Promise(() => {});
            const handles = [{ name: 'Fotos' } as FileSystemHandle];
            const transfers = store.upload([toSource(file, 'Fotos'), toSource(new File([], 'empty'), 'Fotos')], handles);
            store.plan(transfers, { tagIds: [1] });
            store.decide(transfers, true);

            await vi.waitFor(() => expect(save).toHaveBeenCalled(), 4000);
            // The empty one has arrived
            expect(save.mock.lastCall![0]).toMatchObject({
                kind: 'upload',
                user: 'ada',
                handles,
                entries: [{ ...entry, plan: { tagIds: [1] }, removeLocation: true }],
            });

            const { id } = save.mock.lastCall![0];
            await store.cancel(store.items()[0].id);
            await vi.waitFor(() => expect(forget).toHaveBeenCalledWith(id), 4000);
        }, 10_000);

        it('should show what another visit left, and clean the rest', async () => {
            store.init();
            await vi.waitFor(() => expect(store.unfinished()).toStrictEqual([record]));
            expect(store.items()).toMatchObject([{ kind: 'download', name: 'big.mkv', status: 'paused', done: [0] }]);
            expect(PrivateStore.clean).toHaveBeenCalledWith(['r', 'd', 'bob']);

            await store.cancel(store.items()[0].id);
            expect(PrivateStore.remove).toHaveBeenCalledWith('d');
            await vi.waitFor(() => expect(forget).toHaveBeenCalledWith('d'), 4000);
        });

        it('should go on with the files that are the same, without the tags that are gone', async () => {
            store.init();
            await vi.waitFor(() => expect(store.unfinished()).toHaveLength(1));
            const planned = { ...record, entries: [{ ...entry, plan: { tagIds: [1, 2] } }, { ...entry, name: 'gone' }] };
            const upload = vi.spyOn(store, 'upload').mockReturnValue([]);
            await expect(store.goOn(planned, [toSource(new File([], 'other'))])).resolves.toBe(2);
            expect(upload).not.toHaveBeenCalled();

            await expect(store.goOn(planned, [toSource(file, 'Fotos')], new Set([2]))).resolves.toBe(1);
            expect(upload).toHaveBeenCalledWith(
                [{ file, path: 'Fotos', plan: { tagIds: [2] }, removeLocation: false }],
                [],
            );
            expect(store.unfinished()).toStrictEqual([]);
            expect(forget).toHaveBeenCalledWith('r');
        });

        it('should also forget it in the server when it is discarded', async () => {
            const known = { originalName: 'a.txt', path: 'Fotos', size: 7, modifiedAt: '1970-01-01T00:00:00.005Z' };
            const uploads = [{ ...upload('same'), ...known }, { ...upload('other'), ...known, path: '' }];
            await store.discard(record, uploads);

            expect(forget).toHaveBeenCalledWith('r');
            expect(api.uploads.cancel.mock.calls).toStrictEqual([['same']]);
        });

        it('should leave nothing of who logs out', async () => {
            store.init();
            await vi.waitFor(() => expect(store.items()).toHaveLength(1));
            gate = new Promise(() => {});
            store.upload([toSource(file)]);
            await store.leave();

            expect(forget.mock.calls.flat().sort()).toStrictEqual(['d', 'r']);
            expect(PrivateStore.remove).toHaveBeenCalledWith('d');
            await new Promise((resolve) => setTimeout(resolve, 1700));
            expect(save).not.toHaveBeenCalled();
        });
    });

    describe('downloads', () => {
        const small = { id: 'file', name: 'a.txt', size: 25, type: '' } as VitralFile;
        const big = { ...small, name: 'big.mkv', size: 100_000_000 };

        beforeEach(() => {
            api.files.download.mockResolvedValue({ token: 'token', partSize: 50_000_000 } as never);
        });

        it('should give a small file to the browser', async () => {
            const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockReturnValue();
            URL.createObjectURL = vi.fn(() => 'blob:a');
            store.download(small);

            await vi.waitFor(() => expect(click).toHaveBeenCalled());
            expect((click.mock.contexts[0] as HTMLAnchorElement).download).toBe('a.txt');
            await vi.waitFor(() => expect(store.items()).toHaveLength(0));
        });

        it('should not download the same file twice at once, and say when it has just ended', async () => {
            vi.spyOn(HTMLAnchorElement.prototype, 'click').mockReturnValue();
            URL.createObjectURL = vi.fn(() => 'blob:a');

            expect(store.downloadOf('file')).toBeUndefined();
            expect(store.download(small)).toBe(true);
            expect(store.download(small)).toBe(false);
            expect(store.items()).toHaveLength(1);
            expect(store.downloadOf('file')).toMatchObject({ name: 'a.txt' });

            await vi.waitFor(() => expect(store.downloadOf('file')).toBe('ended'));
            expect(store.download(small)).toBe(false);
            expect(api.files.download).toHaveBeenCalledTimes(1);
            // Later it may be wanted again
            await vi.waitFor(() => expect(store.downloadOf('file')).toBeUndefined(), { timeout: 4000 });
            expect(store.download(small)).toBe(true);
        });

        it('should go on with the one that had stopped instead of starting another', async () => {
            store.download(big);
            store.pause(store.items()[0].id);
            await vi.waitFor(() => expect(store.items()[0].status).toBe('paused'));

            expect(store.download(big)).toBe(true);
            expect(store.items()).toHaveLength(1);
            await vi.waitFor(() => expect(store.items()[0].status).toBe('choosing'));
            expect(store.download(big)).toBe(false);
        });

        it('should let choose where to write a big one when there is no private storage', async () => {
            const file = { write: vi.fn(async () => {}), close: vi.fn(async () => {}), abort: vi.fn(async () => {}) };
            const picker = vi.fn(async () => ({ createWritable: async () => file }));
            vi.stubGlobal('showSaveFilePicker', picker);
            store.download(big);
            await vi.waitFor(() => expect(store.items()[0].status).toBe('choosing'));
            const { element, press } = await render();
            expect(element.textContent).toContain('directamente en tu disco');

            await press('Elegir dónde');
            await vi.waitFor(() => expect(file.close).toHaveBeenCalled());
            expect(picker).toHaveBeenCalledWith({ suggestedName: 'big.mkv' });
            expect(file.write).toHaveBeenCalledTimes(2);
            vi.unstubAllGlobals();
        });

        it('should say it when it can not be saved', async () => {
            store.download(big);
            await vi.waitFor(() => expect(store.items()[0].status).toBe('choosing'));
            // There are no service workers here
            await store.saveDirectly(store.items()[0].id);

            expect(store.items()[0]).toMatchObject({ status: 'failed', failure: 'NOT_SAVED' });
            store.forget(store.items()[0].id);
            expect(store.items()).toHaveLength(0);
        });
    });
});
