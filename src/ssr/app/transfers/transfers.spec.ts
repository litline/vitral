import { TestBed } from '@angular/core/testing';

import { getApi } from '@mocks/api.mock';
import { provideAppTesting } from '@mocks/app-testing.mock';

import { Upload, VitralFile } from '@package';

import { RtcConnection } from '../../../transfer/browser/rtc-connection.class';

import { TransferList } from './components/transfer-list/transfer-list';
import { TransfersStore } from './transfers.store';

const upload = (id: string) => ({ id, token: 'token', partSize: 10, parts: [] as number[] }) as unknown as Upload;

describe('Transfers', () => {
    const api = getApi();
    let store: TransfersStore;
    /** What the connections wait for */
    let gate: Promise<void> | undefined;
    const put = vi.fn();
    const get = vi.fn();

    const render = async () => {
        const fixture = TestBed.createComponent(TransferList);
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
                [...element.querySelectorAll('button')].find((button) => button.textContent!.includes(text))!.click();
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
        store.upload(Array.from({ length: 8 }, (_, index) => new File(['content'], `${index}`)));
        expect(store.items()).toHaveLength(8);
        expect(store.running()).toBe(true);

        await vi.waitFor(() => expect(uploaded).toHaveLength(8));
        expect(most).toBe(3);
        await vi.waitFor(() => expect(store.items()).toHaveLength(0));
        expect(store.running()).toBe(false);
    });

    it('should pause, go on and cancel from its card', async () => {
        let open = () => {};
        gate = new Promise((resolve) => (open = resolve));
        store.upload([new File(['a'.repeat(25)], 'a.txt')]);
        await vi.waitFor(() => expect(store.items()[0].active).toHaveLength(3));
        const { element, press } = await render();
        expect(element.textContent).toContain('Subiendo');
        expect(element.textContent).toContain('0 B de 25 B');

        await press('Pausar');
        expect(element.textContent).toContain('Subida en pausa');
        await press('Continuar');
        await vi.waitFor(() => expect(store.items()[0].status).toBe('working'));

        await press('Cancelar');
        expect(api.uploads.cancel).toHaveBeenCalledWith('a.txt');
        expect(element.querySelector('app-transfer-card')).toBeNull();
        open();
    });

    it('should explain why it failed, and try again', async () => {
        api.uploads.create.mockRejectedValueOnce({ status: 409, code: 'QUOTA_EXCEEDED' });
        store.upload([new File(['a'], 'a.txt')]);
        await vi.waitFor(() => expect(store.items()[0].status).toBe('failed'));
        const { element, press } = await render();
        expect(element.textContent).toContain('No cabe en tu espacio');

        await press('Reintentar');
        await vi.waitFor(() => expect(store.items()).toHaveLength(0));
    });

    it('should say what is wrong with the network', async () => {
        vi.mocked(RtcConnection.open).mockRejectedValue(new TypeError('fetch failed'));
        store.upload([new File(['a'], 'a.txt')]);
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
        store.upload([new File(['a'.repeat(100_000)], 'slow')]);

        await vi.waitFor(() => expect(store.items()[0].speed).toBeGreaterThan(0), 3000);
        await vi.waitFor(() => expect(store.items()[0].speed).toBe(0), 15_000);
        await store.cancel(store.items()[0].id);
    }, 20_000);

    it('should show only the first ones when there are many', async () => {
        gate = new Promise(() => {});
        store.upload(Array.from({ length: 8 }, (_, index) => new File(['a'], `${index}`)));
        const { element } = await render();

        expect(element.querySelectorAll('app-transfer-card')).toHaveLength(5);
        expect(element.textContent).toContain('Y 3 más');
        await Promise.all(store.items().map(({ id }) => store.cancel(id)));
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
