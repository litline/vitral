import { crc32 } from 'node:zlib';

import { IConnection } from './connection.interface';
import { ConnectionLostError, PartError } from './errors';
import { PartQueue } from './part-queue.class';
import { OpenStore } from './stored-transfer.class';
import { IDownloadStore } from './stores/download-store.interface';
import { AskPermissions, ZipTransfer } from './zip-transfer.class';

const PART = 10;
const bytes = (length: number, seed: number) => Uint8Array.from({ length }, (_, index) => (index * seed) & 255);

/** Reads it as any program does: from the list at the end */
function unzip(zip: Uint8Array) {
    const buffer = Buffer.from(zip);
    const end = buffer.length - 22;
    expect(buffer.readUInt32LE(end)).toBe(0x06054b50);
    let at = buffer.readUInt32LE(end + 16);

    return Array.from({ length: buffer.readUInt16LE(end + 10) }, () => {
        expect(buffer.readUInt32LE(at)).toBe(0x02014b50);
        const [crc, size, nameLength] = [
            buffer.readUInt32LE(at + 16),
            buffer.readUInt32LE(at + 24),
            buffer.readUInt16LE(at + 28),
        ];
        const local = buffer.readUInt32LE(at + 42);
        const name = buffer.toString('utf8', at + 46, at + 46 + nameLength);
        expect(buffer.readUInt32LE(local)).toBe(0x04034b50);
        const start = local + 30 + nameLength;
        const data = buffer.subarray(start, start + size);
        expect(crc32(data)).toBe(crc);
        at += 46 + nameLength;

        return { name, data: [...data] };
    });
}

describe('ZipTransfer', () => {
    const contents = new Map([
        ['a', bytes(95, 3)],
        ['b', bytes(10, 5)],
        ['c', bytes(0, 1)],
        ['d', bytes(31, 7)],
    ]);
    const files = [
        { id: 'a', path: [], name: 'song.mp3' },
        { id: 'b', path: [], name: 'song.mp3' },
        { id: 'c', path: ['Vacía'], name: 'nada.txt' },
        { id: 'd', path: ['Directos'], name: 'song.mp3' },
    ].map((file) => ({ ...file, size: contents.get(file.id)!.length }));
    const expected = [
        { name: 'song.mp3', data: [...contents.get('a')!] },
        { name: 'song (2).mp3', data: [...contents.get('b')!] },
        { name: 'Vacía/nada.txt', data: [] },
        { name: 'Directos/song.mp3', data: [...contents.get('d')!] },
    ];
    const ask = vi.fn<AskPermissions>();
    const look = vi.fn(async () => files);
    const get = vi.fn<IConnection['get']>();
    let queue: PartQueue;
    let zip: Uint8Array;
    let pieces: number[];
    let finished: boolean;

    const store = (more: Partial<IDownloadStore> = {}): IDownloadStore => ({
        write: async (piece, offset, data) => {
            pieces.push(piece);
            zip.set(data, offset);
        },
        finish: async () => {
            finished = true;
        },
        discard: async () => {},
        ...more,
    });
    const start = async (open: OpenStore, some = files) => {
        const transfer = new ZipTransfer(
            'zip',
            'Ariete.zip',
            some,
            look,
            ask,
            async (file) => {
                zip = new Uint8Array(file.size);
                return open(file);
            },
            queue,
            () => {},
        );
        await transfer.start();

        return transfer;
    };
    const ended = (transfer: ZipTransfer, status = 'done') =>
        vi.waitFor(() => expect(transfer.view.status).toBe(status));

    beforeEach(() => {
        pieces = [];
        finished = false;
        ask.mockImplementation(async (ids) => ({ partSize: PART, tokens: ids }));
        get.mockImplementation(async ({ token, part, onBytes }, length) => {
            // In any order
            await new Promise((resolve) => setTimeout(resolve, (part * 7) % 5));
            onBytes(length);

            return contents.get(token)!.slice(part * PART, part * PART + length);
        });
        queue = new PartQueue({
            open: async () => ({ get, put: async () => {}, roundTrip: async () => undefined, close: () => {} }),
            onState: () => {},
            delay: 1,
        });
    });
    afterEach(() => queue.close());

    it('should be the files, with their names and folders', async () => {
        const open = vi.fn(async () => store());
        const transfer = await start(open);
        await ended(transfer);

        expect(open).toHaveBeenCalledWith({ name: 'Ariete.zip', size: transfer.size, type: 'application/zip' });
        expect(unzip(zip)).toStrictEqual(expected);
        expect(finished).toBe(true);
        expect(transfer.view).toMatchObject({ parts: 15, bytes: transfer.size, size: zip.length });
        // One trip for all of them
        expect(ask).toHaveBeenCalledOnce();
        expect([...pieces].sort((a, b) => a - b)).toStrictEqual(Array.from({ length: transfer.pieces }, (_, n) => n));
    });

    it('should go where the pieces have to arrive in order', async () => {
        let following = 0;
        const waiting = new Map<number, Uint8Array>();
        const received: Uint8Array[] = [];
        const ordered = store({
            accepts: (piece) => piece < following + 3,
            write: async (piece, _offset, data) => {
                waiting.set(piece, data);

                while (waiting.has(following)) {
                    received.push(waiting.get(following++)!);
                }

                ordered.onRoom?.();
            },
        });
        await ended(await start(async () => ordered));

        expect(unzip(Buffer.concat(received))).toStrictEqual(expected);
    });

    it('should go on after a cut and a pause, without starting again', async () => {
        let times = 0;
        const answer = get.getMockImplementation()!;
        get.mockImplementation(async (...request) => {
            if (++times === 4) {
                throw new ConnectionLostError();
            }

            return answer(...request);
        });
        const transfer = await start(async () => store());
        await vi.waitFor(() => expect(transfer.view.done.length).toBeGreaterThan(5));
        transfer.pause();
        const { done } = transfer.view;
        await new Promise((resolve) => setTimeout(resolve, 20));
        times = 100;
        await transfer.start();
        await ended(transfer);

        expect(unzip(zip)).toStrictEqual(expected);
        expect(times - 100).toBe(15 - done.length);
    });

    it('should ask for another permission when the one it has is old', async () => {
        const answer = get.getMockImplementation()!;
        get.mockRejectedValueOnce(new PartError('FORBIDDEN'));
        get.mockImplementation(answer);
        await ended(await start(async () => store()));

        expect(ask.mock.calls.length).toBeGreaterThan(1);
        expect(unzip(zip)).toStrictEqual(expected);
    });

    it('should fail, and never be given as if it was whole, when a file is not there anymore', async () => {
        const gone = Object.assign(new Error(), { status: 404, code: 'NOT_FOUND' });
        ask.mockRejectedValue(gone);
        const transfer = await start(async () => store());
        expect(transfer.view).toMatchObject({ status: 'failed', failure: 'NOT_FOUND' });

        ask.mockResolvedValue({ partSize: PART, tokens: ['a', 'b', 'd'] });
        get.mockImplementation(async ({ token, part }, length) => {
            if (token === 'd') {
                throw new PartError('NOT_FOUND');
            }

            return contents.get(token)!.slice(part * PART, part * PART + length);
        });
        look.mockResolvedValue(files);
        await transfer.start();
        await ended(transfer, 'failed');
        expect(transfer.view.failure).toBe('NOT_FOUND');
        expect(finished).toBe(false);

        // Another one, with what is left
        look.mockResolvedValue(files.slice(0, 3));
        ask.mockResolvedValue({ partSize: PART, tokens: ['a', 'b'] });
        await transfer.start();
        await ended(transfer);
        expect(unzip(zip)).toStrictEqual(expected.slice(0, 3));
    });

    it('should start again in the place the user chooses when there is no room for a copy', async () => {
        const transfer = await start(async () => undefined);
        expect(transfer.view.status).toBe('choosing');
        await transfer.saveIn(store());
        await ended(transfer);
        expect(unzip(zip)).toStrictEqual(expected);

        const full = Object.assign(new Error(), { name: 'QuotaExceededError' });
        let writes = 0;
        const another = await start(async () =>
            store({ copy: true, write: () => (++writes > 5 ? Promise.reject(full) : Promise.resolve()) }),
        );
        await ended(another, 'choosing');
        expect(another.view.done).toHaveLength(0);
        zip.fill(0);
        await another.saveIn(store());
        await ended(another);
        expect(unzip(zip)).toStrictEqual(expected);
    });

    it('should work with nothing but empty files', async () => {
        await ended(await start(async () => store(), [files[2]]));

        expect(unzip(zip)).toStrictEqual([expected[2]]);
        expect(ask).not.toHaveBeenCalled();
    });

    it('should ask for at most a hundred permissions at once', async () => {
        const many = Array.from({ length: 250 }, () => files[1]);
        await ended(await start(async () => store(), many));

        expect(ask.mock.calls.map(([ids]) => ids.length)).toStrictEqual([100, 100, 50]);
        expect(unzip(zip)).toHaveLength(250);
    });
});
