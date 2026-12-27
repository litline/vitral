import { Upload, VitralFile } from '../../package';

import { IConnection } from './connection.interface';
import { DownloadTransfer } from './download-transfer.class';
import { toFailure } from './errors';
import { PartQueue } from './part-queue.class';
import { patient } from './patient.function';
import { OpenStore } from './stored-transfer.class';
import { IDownloadStore } from './stores/download-store.interface';
import { IUploadApi, IUploadSource, UploadTransfer } from './upload-transfer.class';

const content = Uint8Array.from({ length: 95 }, (_, index) => index);
const PART = 10;

describe('Transfers', () => {
    /** Upload part: what arrived in each one */
    const arrived = new Map<number, Uint8Array>();
    let gate: Promise<void> | undefined;
    let queue: PartQueue;

    const connection: IConnection = {
        get: async ({ part, onBytes }, length) => {
            await gate;
            onBytes(length);
            return content.slice(part * PART, part * PART + length);
        },
        put: async ({ part, onBytes }, data) => {
            await gate;
            onBytes(data.length);
            arrived.set(part, data);
        },
        roundTrip: async () => undefined,
        close: () => {},
    };

    beforeEach(() => {
        arrived.clear();
        gate = undefined;
        queue = new PartQueue({ open: async () => ({ ...connection }), onState: () => {}, delay: 1 });
    });
    afterEach(() => queue.close());

    describe('UploadTransfer', () => {
        const api = {
            create: vi.fn<IUploadApi['create']>(),
            complete: vi.fn<IUploadApi['complete']>(),
            cancel: vi.fn<IUploadApi['cancel']>(),
        };
        const file = new File([content], 'a.bin', { type: 'a/b', lastModified: 0 });
        const upload = { id: 'upload', token: 'token', partSize: PART, parts: [] as number[] } as Upload;
        const uploaded = { id: 'upload', name: 'a.bin' } as VitralFile;

        beforeEach(() => {
            api.create.mockResolvedValue(upload);
            api.complete.mockResolvedValue(uploaded);
        });

        it('should send every part and finish', async () => {
            const onDone = vi.fn();
            const transfer = new UploadTransfer({ file, path: '' }, api, queue, () => {}, onDone);
            await transfer.start();

            await vi.waitFor(() => expect(transfer.view.status).toBe('done'));
            expect(api.create).toHaveBeenCalledWith({
                name: 'a.bin',
                size: 95,
                type: 'a/b',
                modifiedAt: '1970-01-01T00:00:00.000Z',
                path: '',
                metadata: {},
            });
            const sent = Array.from({ length: 10 }, (_, part) => [...arrived.get(part)!]).flat();
            expect(sent).toStrictEqual([...content]);
            expect(onDone).toHaveBeenCalledExactlyOnceWith(uploaded);
            expect(transfer.view).toMatchObject({ parts: 10, bytes: 95, active: [] });
        });

        it('should send only what is missing', async () => {
            api.create.mockResolvedValue({ ...upload, parts: [0, 1, 2, 3, 4, 5, 6, 7] });
            const transfer = new UploadTransfer({ file, path: '' }, api, queue, () => {});
            await transfer.start();

            await vi.waitFor(() => expect(transfer.view.status).toBe('done'));
            expect([...arrived.keys()].sort()).toStrictEqual([8, 9]);
        });

        it('should finish at once when nothing is missing, as with an empty file', async () => {
            const transfer = new UploadTransfer({ file: new File([], 'empty'), path: '' }, api, queue, () => {});
            await transfer.start();

            expect(transfer.view).toMatchObject({ status: 'done', parts: 0 });
            expect(arrived.size).toBe(0);
        });

        it('should pause and go on', async () => {
            let free = () => {};
            gate = new Promise((resolve) => (free = resolve));
            const transfer = new UploadTransfer({ file, path: '' }, api, queue, () => {});
            await transfer.start();
            await vi.waitFor(() => expect(transfer.view.active).toHaveLength(4));

            transfer.pause();
            expect(transfer.view).toMatchObject({ status: 'paused', active: [] });
            free();
            gate = undefined;
            await new Promise((resolve) => setTimeout(resolve, 5));
            expect(transfer.view).toMatchObject({ status: 'paused', done: [] });

            await transfer.start();
            await vi.waitFor(() => expect(transfer.view.status).toBe('done'));
        });

        it('should say why it can not start, and try again', async () => {
            api.create.mockRejectedValueOnce(Object.assign(new Error(), { status: 409, code: 'QUOTA_EXCEEDED' }));
            const transfer = new UploadTransfer({ file, path: '' }, api, queue, () => {});
            await transfer.start();
            expect(transfer.view).toMatchObject({ status: 'failed', failure: 'QUOTA_EXCEEDED' });

            await transfer.start();
            await vi.waitFor(() => expect(transfer.view).toMatchObject({ status: 'done', failure: undefined }));
        });

        describe('with what the file says about itself', () => {
            const found = {
                metadata: { camera: 'Canon' },
                location: [{ offset: 8, bytes: new Uint8Array([200, 201, 202, 203]) }],
            };
            const getTransfer = (more: Partial<IUploadSource> = {}) => {
                const transfer = new UploadTransfer({ file, path: 'Fotos', ...more }, api, queue, () => {});
                vi.spyOn(transfer, 'read').mockResolvedValue(found);

                return transfer;
            };

            it('should send the file without the location', async () => {
                const transfer = getTransfer({ removeLocation: true });
                await transfer.start();
                await vi.waitFor(() => expect(transfer.view.status).toBe('done'));

                expect(api.create.mock.lastCall![0]).toMatchObject({ path: 'Fotos', metadata: found.metadata });
                expect(api.create.mock.lastCall![0].location).toBeUndefined();
                expect([...arrived.get(0)!]).toStrictEqual([0, 1, 2, 3, 4, 5, 6, 7, 200, 201]);
                expect([...arrived.get(1)!].slice(0, 3)).toStrictEqual([202, 203, 12]);
            });

            it('should send it as it is, and how to take it out later', async () => {
                const transfer = getTransfer({ removeLocation: false });
                await transfer.start();
                await vi.waitFor(() => expect(transfer.view.status).toBe('done'));

                expect(api.create.mock.lastCall![0].location).toStrictEqual([{ offset: 8, data: 'yMnKyw==' }]);
                expect([...arrived.get(0)!]).toStrictEqual([...content.slice(0, 10)]);
            });

            it('should send the plan once, and know when it was too late', async () => {
                gate = new Promise(() => {});
                const plan = { tagIds: [1] };
                const transfer = getTransfer({ plan });
                await transfer.start();
                expect(api.create.mock.lastCall![0].prepared).toStrictEqual(plan);
                expect(transfer.late).toBe(false);

                await transfer.renew();
                expect(api.create.mock.lastCall![0].prepared).toBeUndefined();
                transfer.plan = { tagIds: [2] };
                expect(transfer.late).toBe(true);
                transfer.sent();
                expect(transfer.late).toBe(false);
            });
        });

        it('should cancel it also in the server', async () => {
            const transfer = new UploadTransfer({ file, path: '' }, api, queue, () => {});
            await transfer.cancel();
            expect(api.cancel).not.toHaveBeenCalled();

            gate = new Promise(() => {});
            await transfer.start();
            await transfer.cancel();
            expect(api.cancel).toHaveBeenCalledWith('upload');
        });
    });

    describe('DownloadTransfer', () => {
        const file = { id: 'file', name: 'a.bin', size: 95 } as VitralFile;
        const download = vi.fn();
        const openStore = vi.fn<OpenStore>();
        const saved = new Uint8Array(95);

        const getStore = (properties: Omit<Partial<IDownloadStore>, 'write'> = {}) => ({
            finish: vi.fn(async () => {}),
            discard: vi.fn(async () => {}),
            ...properties,
            write: vi.fn(async (_part: number, offset: number, data: Uint8Array<ArrayBuffer>) => {
                saved.set(data, offset);
            }),
        });

        beforeEach(() => {
            saved.fill(0);
            download.mockResolvedValue({ token: 'token', partSize: PART });
        });

        it('should put every part in its place and give the file', async () => {
            const store = getStore({ copy: true });
            openStore.mockResolvedValue(store);
            const transfer = new DownloadTransfer(file, download, openStore, queue, () => {});
            await transfer.start();

            await vi.waitFor(() => expect(transfer.view.status).toBe('done'));
            expect(saved).toStrictEqual(content);
            expect(store.finish).toHaveBeenCalledTimes(1);

            // Only when the user says that the file is there
            expect(store.discard).not.toHaveBeenCalled();
            expect(transfer.view.copy).toBe(true);
            await transfer.release();
            expect(store.discard).toHaveBeenCalledTimes(1);
            expect(transfer.view.copy).toBe(false);
        });

        it('should wait for the store that needs them in order', async () => {
            let following = 0;
            const store: ReturnType<typeof getStore> & IDownloadStore = getStore({
                accepts: (part) => part < following + 2,
            });
            store.write.mockImplementation(async (part, offset, data) => {
                expect(part).toBeLessThan(following + 2);
                saved.set(data, offset);

                if (part === following) {
                    following += 1;
                    store.onRoom!();
                }
            });
            openStore.mockResolvedValue(store);
            const transfer = new DownloadTransfer(file, download, openStore, queue, () => {});
            await transfer.start();
            // A part that arrived early lets the next one advance when the user of the store asks
            const pushing = setInterval(() => {
                following = Math.min(10, following + 1);
                store.onRoom!();
            }, 1);

            await vi.waitFor(() => expect(transfer.view.status).toBe('done'));
            clearInterval(pushing);
            expect(saved).toStrictEqual(content);
        });

        it('should let the user choose when there is no space for two copies', async () => {
            openStore.mockResolvedValue(undefined);
            const transfer = new DownloadTransfer(file, download, openStore, queue, () => {});
            await transfer.start();
            expect(transfer.view.status).toBe('choosing');

            await transfer.saveIn(getStore());
            await vi.waitFor(() => expect(transfer.view).toMatchObject({ status: 'done', copy: false }));
            expect(saved).toStrictEqual(content);
        });

        it('should let the user choose when the space ends halfway', async () => {
            const store = getStore({ copy: true });
            store.write
                .mockResolvedValueOnce()
                .mockRejectedValue(Object.assign(new Error(), { name: 'QuotaExceededError' }));
            openStore.mockResolvedValue(store);
            const transfer = new DownloadTransfer(file, download, openStore, queue, () => {});
            await transfer.start();

            await vi.waitFor(() => expect(transfer.view).toMatchObject({ status: 'choosing', done: [] }));
            expect(store.discard).toHaveBeenCalled();
        });

        it('should start again when what was saved is lost', async () => {
            gate = new Promise(() => {});
            const store: IDownloadStore = getStore({ broken: true });
            openStore.mockResolvedValue(store);
            const transfer = new DownloadTransfer(file, download, openStore, queue, () => {});
            await transfer.start();

            store.onBroken!(Object.assign(new Error(), { name: 'NotSavedError' }));
            expect(transfer.view).toMatchObject({ status: 'failed', failure: 'NOT_SAVED' });

            gate = undefined;
            openStore.mockResolvedValue(getStore());
            await transfer.start();
            await vi.waitFor(() => expect(transfer.view.status).toBe('done'));
            expect(openStore).toHaveBeenCalledTimes(2);
        });

        describe('of another visit', () => {
            const store = getStore({ copy: true, id: 'copy' });
            const saved = { id: 'copy', partSize: PART, done: [0, 1, 2, 3, 4], open: vi.fn(), remove: vi.fn() };
            const get = vi.spyOn(connection, 'get');
            const parts = () => get.mock.calls.map(([{ part }]) => part).sort();
            const recall = () => new DownloadTransfer(file, download, openStore, queue, () => {}, saved);

            beforeEach(() => {
                saved.open.mockResolvedValue(store);
                saved.remove.mockResolvedValue(undefined);
                openStore.mockResolvedValue(getStore());
                download.mockResolvedValue({ token: 'token', partSize: PART, file });
            });

            it('should wait for the user, and ask only for what is missing', async () => {
                const transfer = recall();
                expect(transfer.view).toMatchObject({ status: 'paused', done: [0, 1, 2, 3, 4], bytes: 50 });
                expect(transfer.progress).toMatchObject({ id: 'copy', done: [0, 1, 2, 3, 4] });

                await transfer.start();
                await vi.waitFor(() => expect(transfer.view.status).toBe('done'));
                expect(parts()).toStrictEqual([5, 6, 7, 8, 9]);
                expect(openStore).not.toHaveBeenCalled();
                expect(transfer.progress).toBeUndefined();
            });

            it.each([
                ['the browser deleted it', () => saved.open.mockRejectedValue(new Error('NotFoundError'))],
                [
                    'the file is not the same anymore',
                    () => download.mockResolvedValue({ token: 'token', partSize: PART, file: { ...file, hasLocation: true } }),
                ],
            ])('should start again when %s', async (_, change) => {
                change();
                const transfer = recall();
                await transfer.start();
                await vi.waitFor(() => expect(transfer.view.status).toBe('done'));

                expect(parts()).toHaveLength(10);
                expect(saved.remove).toHaveBeenCalled();
            });

            it('should delete it when it is cancelled, but not when it is paused while it opens', async () => {
                await recall().cancel();
                expect(saved.remove).toHaveBeenCalledTimes(1);

                let opened!: (value: typeof store) => void;
                saved.open.mockReturnValueOnce(new Promise((resolve) => (opened = resolve)));
                const transfer = recall();
                const starting = transfer.start();
                await vi.waitFor(() => expect(saved.open).toHaveBeenCalled());
                transfer.pause();
                const again = transfer.start();
                opened(store);
                await Promise.all([starting, again]);
                await vi.waitFor(() => expect(transfer.view.status).toBe('done'));
                expect(saved.open).toHaveBeenCalledTimes(1);
                expect(store.discard).not.toHaveBeenCalled();
            });
        });

        it('should delete what arrived when it is cancelled', async () => {
            gate = new Promise(() => {});
            const store = getStore();
            openStore.mockResolvedValue(store);
            const transfer = new DownloadTransfer(file, download, openStore, queue, () => {});
            await transfer.start();
            await transfer.cancel();

            expect(store.discard).toHaveBeenCalled();
        });
    });
});

describe('patient', () => {
    const { signal } = new AbortController();

    it('should wait for the network, and not for a no', async () => {
        const work = vi
            .fn()
            .mockRejectedValueOnce(new TypeError('fetch failed'))
            .mockRejectedValueOnce({ status: 503 })
            .mockResolvedValueOnce('done');
        await expect(patient(work, signal, 1)).resolves.toBe('done');

        work.mockRejectedValue({ status: 404 });
        await expect(patient(work, signal, 1)).rejects.toStrictEqual({ status: 404 });
    });

    it('should stop waiting when it is cancelled', async () => {
        const aborter = new AbortController();
        const waiting = patient(() => Promise.reject(new TypeError('fetch failed')), aborter.signal, 60_000);
        setTimeout(() => aborter.abort());

        await expect(waiting).rejects.toMatchObject({ name: 'AbortError' });
    });
});

describe('toFailure', () => {
    it.each([
        [{ code: 'STORAGE_FULL', status: 409 }, 'STORAGE_FULL'],
        [{ code: 'NOT_FOUND' }, 'NOT_FOUND'],
        [{ status: 401 }, 'NO_ACCESS'],
        [{ name: 'NotReadableError', code: 0 }, 'UNREADABLE'],
        [{ name: 'QuotaExceededError', code: 22 }, 'NOT_SAVED'],
        [undefined, 'UNKNOWN'],
    ])('should explain %j', (error, failure) => {
        expect(toFailure(error)).toBe(failure);
    });
});
