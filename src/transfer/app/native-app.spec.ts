import { clearMocks, mockIPC } from '@tauri-apps/api/mocks';

import { readFile } from '../../metadata/read-file.function';

import { ITransferView } from '../browser/transfer.class';
import { ConnectionBlockedError, ConnectionLostError, PartError, toFailure } from '../browser/errors';

import { isApp, isLinuxApp, isPhoneApp } from './is-app.function';
import { NativeApp } from './native-app.class';

type Values = Record<string, unknown> & { moved?: { onmessage(bytes: number): void } };

const FILE = { id: 'f1', name: 'a.txt', path: 'Fotos', size: 10, modified: 5, type: 'text/plain' };
const access = { id: 'node', addresses: ['1.2.3.4:5'], relays: [], ticket: 'ticket' };

describe('App', () => {
    const answer = vi.fn<(command: string, values: Values) => unknown>();
    const getAccess = vi.fn(async (_device: string) => access);
    let link: { alive: boolean; direct: boolean; roundTrip: number | null };
    let app: NativeApp;

    beforeEach(() => {
        vi.stubGlobal('window', globalThis);
        link = { alive: false, direct: true, roundTrip: 20 };
        answer.mockImplementation((command) => (command === 'link' ? link : command === 'device' ? 'me' : undefined));
        getAccess.mockResolvedValue(access);
        mockIPC((command, values) => answer(command, values as Values));
        app = new NativeApp(getAccess);
    });
    afterEach(() => {
        clearMocks();
        vi.unstubAllGlobals();
    });

    const commands = () => answer.mock.calls.map(([command]) => command);
    const fail = (code: string) =>
        answer.mockImplementation((command) => {
            if (command === 'link') {
                return { ...link, alive: true };
            }

            throw { code };
        });

    it('should know where it is', () => {
        expect(isApp()).toBe(false);
        vi.stubGlobal('isTauri', true);
        expect(isApp()).toBe(true);
        expect(isPhoneApp()).toBe(false);
        vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 (Linux; Android 16; wv)' });
        expect(isPhoneApp()).toBe(true);
        expect(isLinuxApp()).toBe(false);
        vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/605.1.15' });
        expect([isLinuxApp(), isPhoneApp()]).toStrictEqual([true, false]);
    });

    it('should open one connection for everything that is asked at once', async () => {
        const direct = vi.fn();
        app.onDirect = direct;
        answer.mockImplementation((command, values) => {
            if (command === 'connect') {
                expect(values).toStrictEqual({ node: { id: 'node', addresses: ['1.2.3.4:5'], relays: [] }, ticket: 'ticket' });
                link = { ...link, alive: true, direct: false };
            }

            return command === 'link' ? link : 'me';
        });

        const [connection] = await Promise.all([app.open(), app.open()]);
        expect(getAccess).toHaveBeenCalledExactlyOnceWith('me');
        expect(direct).toHaveBeenLastCalledWith(false);

        link.direct = true;
        await expect(connection.roundTrip()).resolves.toBe(20);
        expect(direct).toHaveBeenLastCalledWith(true);
        await app.open();
        expect(getAccess).toHaveBeenCalledOnce();
    });

    it('should move the parts without reading them here', async () => {
        const onBytes = vi.fn();
        const request = { token: 'token', part: 1, onBytes };
        const file = (await pick()).files[0].file;
        const connection = await app.open();
        const patch = (offset: number) => ({ offset, bytes: new Uint8Array(2) });
        answer.mockImplementation((_command, { moved }) => moved?.onmessage(4));

        await connection.sendFile!(request, { file, offset: 5, length: 5, patches: [patch(0), patch(4), patch(10)] });
        expect(answer).toHaveBeenLastCalledWith(
            'put',
            expect.objectContaining({
                place: { token: 'token', part: 1, file: 'f1', offset: 5, length: 5 },
                patches: [{ offset: 4, bytes: [0, 0] }],
            }),
        );
        expect(onBytes).toHaveBeenCalledWith(4);
        expect(() => connection.put(request, new Uint8Array())).toThrow();
        expect(() => connection.get(request, 1)).toThrow();
    });

    it('should save a download and say where it is', async () => {
        const saved = vi.fn();
        app.onSaved = saved;
        answer.mockImplementation((command) => ({ create: 'd1', finish: 'a (1).txt', link })[command]);
        const store = await app.createStore('a.txt', 10);
        const connection = await app.open();

        await connection.saveFile!({ token: 'token', part: 0, onBytes: () => {} }, { store, offset: 0, length: 10 });
        expect(answer.mock.lastCall![1]).toMatchObject({ place: { file: 'd1', offset: 0, length: 10 } });
        await store.finish();
        expect(answer).toHaveBeenLastCalledWith('finish', { target: 'd1', size: 10 });
        expect(saved).toHaveBeenCalledWith('d1', 'a (1).txt');
        expect(() => store.write(0, 0, new Uint8Array())).toThrow();

        await app.reveal('d1');
        await store.discard();
        await app.removeStore('d1');
        await expect(app.openStore('d1', 10)).resolves.toMatchObject({ id: 'd1' });
        await app.clean(['d1']);
        expect(commands().slice(-5)).toStrictEqual(['reveal', 'discard', 'discard', 'resume', 'clean']);
    });

    it('should stop the part when it is closed', async () => {
        const store = await app.createStore('a', 1);
        const connection = await app.open();
        const request = { token: 'token', part: 0, onBytes: () => {} };
        let cancel = (_error: unknown) => {};
        answer.mockImplementation((command) =>
            command === 'get' ? new Promise((_, reject) => (cancel = reject)) : cancel({ code: 'LOST' }),
        );

        const moving = connection.saveFile!(request, { store, offset: 0, length: 1 });
        connection.close();
        await expect(moving).rejects.toBeInstanceOf(ConnectionLostError);
        expect(answer.mock.lastCall![1]['lane']).toBe(answer.mock.calls.at(-2)![1]['lane']);
        await expect(connection.saveFile!(request, { store, offset: 0, length: 1 })).rejects.toBeInstanceOf(
            ConnectionLostError,
        );
        expect(commands().filter((command) => command === 'get')).toHaveLength(1);
    });

    it('should explain what fails as in a browser', async () => {
        answer.mockImplementation((command) => {
            if (command === 'connect') {
                throw { code: 'BLOCKED' };
            }

            return command === 'link' ? link : 'me';
        });
        await expect(app.open()).rejects.toBeInstanceOf(ConnectionBlockedError);

        fail('NO_SPACE');
        await expect(app.clean([])).rejects.toStrictEqual(new PartError('NO_SPACE'));
        fail('UNREADABLE');
        expect(toFailure(await app.clean([]).catch((error) => error))).toBe('UNREADABLE');
        fail('NOT_SAVED');
        expect(toFailure(await app.clean([]).catch((error) => error))).toBe('NOT_SAVED');
        answer.mockImplementation(() => {
            throw 'not allowed';
        });
        await expect(app.clean([])).rejects.toBe('not allowed');
    });

    const pick = async () => {
        answer.mockImplementation((command) => (command === 'link' ? { ...link, alive: true } : { roots: ['r1'], files: [FILE] }));

        return (await app.pick(true))!;
    };

    it('should give the files that the user chooses', async () => {
        const { files, handles } = await pick();
        expect(answer).toHaveBeenLastCalledWith('pick', { folder: true });
        expect(handles).toStrictEqual([{ root: 'r1' }]);
        expect(files).toMatchObject([{ path: 'Fotos', file: { name: 'a.txt', size: 10, lastModified: 5 } }]);

        answer.mockReturnValue(null);
        await expect(app.pick(false)).resolves.toBeUndefined();

        answer.mockReturnValue([FILE]);
        await expect(app.openAgain([{ root: 'r1' }])).resolves.toHaveLength(1);
        expect(answer).toHaveBeenLastCalledWith('open_again', { roots: ['r1'] });

        const dropped = vi.fn();
        answer.mockImplementation((_command, { chosen }) =>
            (chosen as { onmessage(value: unknown): void }).onmessage({ roots: [], files: [FILE] }),
        );
        await app.onDrop(dropped);
        expect(dropped).toHaveBeenCalledWith({ files: [expect.objectContaining({ path: 'Fotos' })], handles: [] });
    });

    it('should tell a phone how the transfers go', async () => {
        const view = (id: string, status: string, bytes = 0) =>
            ({ id, name: `${id}.txt`, kind: 'upload', size: 10, bytes, status }) as ITransferView;
        const notices = () => answer.mock.calls.map(([, { notice }]) => notice);
        const told = async () => {
            await new Promise((resolve) => setTimeout(resolve));
            const all = notices();
            answer.mockClear();

            return all;
        };
        const now = vi.spyOn(Date, 'now').mockReturnValue(0);
        app = new NativeApp(getAccess, (key, values) => [key, ...Object.values(values ?? {})].join(' '));

        app.follow([view('old', 'paused')]);
        await expect(told()).resolves.toStrictEqual([]);

        app.follow([view('a', 'working', 5), view('b', 'waiting')]);
        // Too soon to draw it again
        app.follow([view('a', 'working', 6), view('b', 'waiting')]);
        await expect(told()).resolves.toStrictEqual([{ title: 'upload', text: 'files 0 2', percent: 25 }]);

        now.mockReturnValue(2000);
        app.arrived(view('a', 'finishing', 10));
        app.follow([view('b', 'working'), { ...view('c', 'waiting'), kind: 'download' }]);
        await expect(told()).resolves.toStrictEqual([{ title: 'mixed', text: 'files 1 3', percent: 33 }]);

        // The last one was cancelled
        app.arrived(view('b', 'finishing', 10));
        app.follow([]);
        app.follow([]);
        await expect(told()).resolves.toStrictEqual([{ title: 'ended', text: 'files 2 2' }]);

        app.follow([view('d', 'working')]);
        app.follow([view('d', 'paused')]);
        app.follow([view('d', 'working')]);
        app.follow([view('d', 'failed')]);
        await expect(told()).resolves.toMatchObject([{ percent: 0 }, null, { percent: 0 }, { title: 'broken', text: 'd.txt' }]);
        now.mockRestore();

        app.paint(true);
        await vi.waitFor(() => expect(answer).toHaveBeenLastCalledWith('theme', { dark: true }));
    });

    it('should read of a file only what is asked for', async () => {
        const data = new TextEncoder().encode('0123456789');
        const { file } = (await pick()).files[0];
        answer.mockImplementation((_command, { offset, length }) =>
            data.slice(offset as number, (offset as number) + (length as number)).buffer,
        );
        const text = (blob: Blob) => blob.text();

        await expect(text(file)).resolves.toBe('0123456789');
        await expect(text(file.slice(2, 5))).resolves.toBe('234');
        await expect(text(file.slice(2, 8).slice(-3))).resolves.toBe('567');
        await expect(text(file.slice(20))).resolves.toBe('');
        expect(file.slice(2, 5).size).toBe(3);
        await expect(new Response(file.stream()).text()).resolves.toBe('0123456789');
        await expect(file.bytes()).resolves.toStrictEqual(data);
        // The ones that read metadata do not notice
        await expect(readFile(file)).resolves.toStrictEqual({ metadata: {}, location: [] });
    });
});
