import { createHash } from 'node:crypto';

import { BlockIoError } from '../../block-io/block-io-error.class';

import { signGrant } from '../protocol/grant-token.function';
import { Grant } from '../protocol/grant.type';
import { ChannelSession, IChannel, ISessionOptions } from './channel-session.class';

const SECRET = 'secret';
const PART = 100_000;
const SIZE = 250_000;

const file = Uint8Array.from({ length: SIZE }, (_, index) => index % 251);
const sha256 = (data: Uint8Array) => createHash('sha256').update(data).digest('hex');
const token = (grant: Partial<Grant> = {}) =>
    signGrant(
        {
            kind: 'download',
            blob: 'blob',
            user: 'ada',
            size: SIZE,
            partSize: PART,
            exp: Date.now() / 1000 + 60,
            ...grant,
        } as Grant,
        SECRET,
    );
const upload = () => token({ kind: 'upload', upload: 'upload' });

describe('ChannelSession', () => {
    const channel = {
        sendText: vi.fn<IChannel['sendText']>(),
        sendBinary: vi.fn<IChannel['sendBinary']>(),
        buffered: vi.fn<IChannel['buffered']>(),
        drained: vi.fn<IChannel['drained']>(),
    };
    const blockIo = {
        delete: vi.fn<ISessionOptions['blockIo']['delete']>(),
        read: vi.fn<ISessionOptions['blockIo']['read']>(),
        upload: vi.fn<ISessionOptions['blockIo']['upload']>(),
    };
    const store = vi.fn<ISessionOptions['store']>();
    const onError = vi.fn();
    let session: ChannelSession;

    const answers = () => channel.sendText.mock.calls.map(([text]) => JSON.parse(text));
    const ask = (request: object) => session.receive(JSON.stringify(request));
    /** Puts a part as a browser does: without waiting between messages */
    const put = async (data: Uint8Array, request: object = {}) => {
        const sent = [ask({ type: 'put', id: 1, token: upload(), part: 0, sha256: sha256(data), ...request })];

        for (let offset = 0; offset < data.length; offset += 65_536) {
            sent.push(session.receive(data.subarray(offset, offset + 65_536)));
        }

        await Promise.all(sent);
    };

    beforeEach(() => {
        channel.buffered.mockReturnValue(0);
        blockIo.read.mockImplementation(async (_id, offset, length) => file.slice(offset, offset + length));
        blockIo.upload.mockImplementation(async (data) => ({ id: 'new', size: data.length, createdAt: '' }));
        blockIo.delete.mockResolvedValue();
        store.mockResolvedValue(true);
        session = new ChannelSession(channel, 'ada', { secret: SECRET, blockIo, store, onError });
    });

    describe('get', () => {
        it('should send the bytes of the part, and how to check them', async () => {
            await ask({ type: 'get', id: 7, token: token(), part: 2 });

            const sent = Buffer.concat(channel.sendBinary.mock.calls.map(([data]) => data));
            expect(blockIo.read).toHaveBeenCalledWith('blob', 200_000, 50_000);
            expect(sent.equals(file.subarray(200_000))).toBe(true);
            expect(answers()).toStrictEqual([{ type: 'sent', id: 7, sha256: sha256(sent) }]);
        });

        it('should wait while there is too much on its way', async () => {
            let free = () => {};
            channel.buffered.mockReturnValueOnce(5_000_000);
            channel.drained.mockReturnValue(new Promise((resolve) => (free = resolve)));
            const sending = ask({ type: 'get', id: 7, token: token(), part: 0 });

            await vi.waitFor(() => expect(channel.drained).toHaveBeenCalled());
            expect(channel.sendBinary).not.toHaveBeenCalled();
            free();
            await sending;
            expect(channel.sendBinary).toHaveBeenCalledTimes(2);
        });

        it.each([
            ['of someone else', { user: 'bob' }, 0, 'FORBIDDEN'],
            ['old', { exp: 1 }, 0, 'FORBIDDEN'],
            ['to upload', { kind: 'upload' as const }, 0, 'FORBIDDEN'],
            ['fine, but of a part that does not exist', {}, 3, 'BAD_REQUEST'],
        ])('should refuse a token that is %s', async (_, grant, part, code) => {
            await ask({ type: 'get', id: 7, token: token(grant), part });

            expect(answers()).toStrictEqual([{ type: 'error', id: 7, code }]);
            expect(blockIo.read).not.toHaveBeenCalled();
            expect(onError).not.toHaveBeenCalled();
        });

        it.each([
            [new BlockIoError(404, 'NOT_FOUND', ''), 'NOT_FOUND'],
            [new BlockIoError(500, 'DAMAGED', ''), 'UNAVAILABLE'],
            [new TypeError('fetch failed'), 'UNAVAILABLE'],
        ])('should tell that Block IO failed: %s', async (error, code) => {
            blockIo.read.mockRejectedValue(error);
            await ask({ type: 'get', id: 7, token: token(), part: 0 });

            expect(answers()).toStrictEqual([{ type: 'error', id: 7, code }]);
            expect(onError).toHaveBeenCalledWith(error);
        });

        it('should do one thing at a time', async () => {
            let read = (_: Uint8Array<ArrayBuffer>) => {};
            blockIo.read.mockReturnValue(new Promise((resolve) => (read = resolve)));
            const first = ask({ type: 'get', id: 1, token: token(), part: 0 });
            await ask({ type: 'get', id: 2, token: token(), part: 1 });

            expect(answers()).toStrictEqual([{ type: 'error', id: 2, code: 'BAD_REQUEST' }]);
            read(new Uint8Array(1));
            await first;
            expect(answers().at(-1)).toMatchObject({ type: 'sent', id: 1 });
        });
    });

    describe('put', () => {
        const data = file.slice(0, PART);

        it('should say that it is stored only after the API knows it', async () => {
            let finish = (_: boolean) => {};
            store.mockReturnValue(new Promise((resolve) => (finish = resolve)));
            const putting = put(data);

            await vi.waitFor(() => expect(store).toHaveBeenCalled());
            expect(answers()).toStrictEqual([]);
            finish(true);
            await putting;

            expect(answers()).toStrictEqual([{ type: 'stored', id: 1 }]);
            expect(Buffer.from(blockIo.upload.mock.calls[0][0]).equals(data)).toBe(true);
            expect(store).toHaveBeenCalledWith('upload', {
                number: 0,
                blob: 'new',
                size: PART,
                sha256: sha256(data),
            });
            expect(blockIo.delete).not.toHaveBeenCalled();
        });

        it('should refuse what arrived wrong', async () => {
            await put(data, { sha256: sha256(file) });

            expect(answers()).toStrictEqual([{ type: 'error', id: 1, code: 'CORRUPT' }]);
            expect(blockIo.upload).not.toHaveBeenCalled();
        });

        it('should refuse more bytes than the part has, and go on with the next one', async () => {
            await put(file.slice(0, PART + 1));
            expect(answers()).toStrictEqual([{ type: 'error', id: 1, code: 'BAD_REQUEST' }]);

            await put(data, { id: 2 });
            expect(answers().at(-1)).toStrictEqual({ type: 'stored', id: 2 });
        });

        it('should ignore the bytes of a part that was refused', async () => {
            await put(data, { token: token() });

            expect(answers()).toStrictEqual([{ type: 'error', id: 1, code: 'FORBIDDEN' }]);
            expect(blockIo.upload).not.toHaveBeenCalled();
        });

        it('should delete the blob when the API already had the part', async () => {
            store.mockResolvedValue(false);
            await put(data);

            expect(blockIo.delete).toHaveBeenCalledWith('new');
            expect(answers()).toStrictEqual([{ type: 'stored', id: 1 }]);
        });

        it('should delete the blob when the upload was cancelled', async () => {
            store.mockResolvedValue(undefined);
            await put(data);

            expect(blockIo.delete).toHaveBeenCalledWith('new');
            expect(answers()).toStrictEqual([{ type: 'error', id: 1, code: 'NOT_FOUND' }]);
        });

        it('should keep the blob when the API does not answer, because it may have noted it', async () => {
            store.mockRejectedValue(new Error('timeout'));
            await put(data);

            expect(blockIo.delete).not.toHaveBeenCalled();
            expect(answers()).toStrictEqual([{ type: 'error', id: 1, code: 'UNAVAILABLE' }]);
            expect(onError).toHaveBeenCalled();
        });

        it('should tell that there is no space', async () => {
            blockIo.upload.mockRejectedValue(new BlockIoError(507, 'NO_SPACE', ''));
            await put(data);

            expect(answers()).toStrictEqual([{ type: 'error', id: 1, code: 'NO_SPACE' }]);
        });
    });

    it('should survive to what is not a request, and to a channel that closed', async () => {
        await session.receive('{');
        expect(answers()).toStrictEqual([{ type: 'error', id: 0, code: 'BAD_REQUEST' }]);

        channel.sendText.mockImplementation(() => {
            throw new Error('closed');
        });
        await expect(session.receive('{')).resolves.toBeUndefined();
    });
});
