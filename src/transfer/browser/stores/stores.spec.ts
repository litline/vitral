import { DiskStore } from './disk-store.class';
import { StreamStore } from './stream-store.class';

const part = (value: number) => new Uint8Array([value]);

describe('StreamStore', () => {
    const open = (total: number) => {
        const { port1, port2 } = new MessageChannel();
        const store = new StreamStore(port1, total);
        const received: { type: string; data?: Uint8Array }[] = [];

        store.onRoom = vi.fn();
        store.onBroken = vi.fn();
        port2.onmessage = ({ data }) => received.push(data);
        onTestFinished(() => port2.close());

        return { store, received, pull: () => port2.postMessage({ type: 'pull' }), port: port2 };
    };

    it('should give the parts in order, when the browser asks for them', async () => {
        const { store, received, pull, port } = open(2);

        await store.write(1, 1, part(1));
        pull();
        await new Promise((resolve) => setTimeout(resolve, 5));
        expect(received).toStrictEqual([]);

        await store.write(0, 0, part(0));
        await vi.waitFor(() => expect(received).toStrictEqual([{ type: 'part', data: part(0) }]));
        pull();
        await vi.waitFor(() => expect(received.at(-1)).toStrictEqual({ type: 'part', data: part(1) }));
        pull();
        await vi.waitFor(() => expect(received.at(-1)).toStrictEqual({ type: 'end' }));

        port.postMessage({ type: 'closed' });
        await expect(store.finish()).resolves.toBeUndefined();
    });

    it('should not take parts that are too far', async () => {
        const { store, pull } = open(100);
        expect(store.accepts(11)).toBe(true);
        expect(store.accepts(12)).toBe(false);

        await store.write(0, 0, part(0));
        pull();
        await vi.waitFor(() => expect(store.onRoom).toHaveBeenCalled());
        expect(store.accepts(12)).toBe(true);
    });

    it('should notice that the user cancelled it in the browser', async () => {
        const { store, port } = open(2);
        port.postMessage({ type: 'cancelled' });

        await vi.waitFor(() => expect(store.onBroken).toHaveBeenCalled());
        await expect(store.write(0, 0, part(0))).rejects.toMatchObject({ name: 'NotSavedError' });
    });
});

describe('DiskStore', () => {
    const file = { write: vi.fn(), close: vi.fn(), abort: vi.fn() };
    const picker = vi.fn();

    afterEach(() => vi.unstubAllGlobals());

    it('should write in any order in the file of the user', async () => {
        expect(DiskStore.supported).toBe(false);
        vi.stubGlobal('showSaveFilePicker', picker);
        expect(DiskStore.supported).toBe(true);
        picker.mockResolvedValue({ createWritable: async () => file });
        file.abort.mockRejectedValue(new Error('already closed'));

        const store = (await DiskStore.open('a.bin'))!;
        await store.write(3, 30, part(3));
        await store.finish();
        await store.discard();

        expect(picker).toHaveBeenCalledWith({ suggestedName: 'a.bin' });
        expect(file.write).toHaveBeenCalledWith({ type: 'write', position: 30, data: part(3) });
        expect(file.close).toHaveBeenCalled();
    });

    it('should do nothing if the user changes its mind', async () => {
        vi.stubGlobal('showSaveFilePicker', picker);
        picker.mockRejectedValueOnce(Object.assign(new Error(), { name: 'AbortError' }));
        await expect(DiskStore.open('a.bin')).resolves.toBeUndefined();

        picker.mockRejectedValueOnce(Object.assign(new Error('no'), { name: 'NotAllowedError' }));
        await expect(DiskStore.open('a.bin')).rejects.toThrow('no');
    });
});
