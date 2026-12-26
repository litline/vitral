import { BlockIoClient } from './block-io-client.class';

const reply = (body: unknown, init?: ResponseInit) => new Response(body === null ? null : JSON.stringify(body), init);

describe('BlockIoClient', () => {
    const fetchMock = vi.fn<typeof fetch>();
    const client = new BlockIoClient('http://block-io', 'token', 1);

    beforeEach(() => vi.stubGlobal('fetch', fetchMock));
    afterEach(() => vi.unstubAllGlobals());

    it('should upload with its token and metadata of only ASCII letters', async () => {
        fetchMock.mockResolvedValue(reply({ id: 'a', size: 1 }, { status: 201 }));

        await expect(client.upload(new Uint8Array(1), { name: 'año 🎉' })).resolves.toMatchObject({ id: 'a' });

        const [url, init] = fetchMock.mock.calls[0];
        const headers = init!.headers as Record<string, string>;
        expect(url).toBe('http://block-io/blobs');
        expect(headers['authorization']).toBe('Bearer token');
        expect(headers['x-blob-metadata']).toMatch(/^[\x20-\x7e]+$/);
        expect(JSON.parse(headers['x-blob-metadata'])).toStrictEqual({ name: 'año 🎉' });
    });

    it('should wait when there are too many transfers', async () => {
        const busy = () => Promise.resolve(reply({ code: 'TOO_MANY_TRANSFERS' }, { status: 503 }));
        fetchMock.mockImplementationOnce(busy).mockResolvedValueOnce(reply({ id: 'b' }));

        await expect(client.join(['a'], {})).resolves.toStrictEqual({ id: 'b' });

        fetchMock.mockImplementation(busy);
        await expect(client.join(['a'], {})).rejects.toMatchObject({ code: 'TOO_MANY_TRANSFERS' });
        expect(fetchMock).toHaveBeenCalledTimes(2 + 6);
    });

    it('should read exactly what is asked for', async () => {
        fetchMock.mockImplementation(() => Promise.resolve(new Response(new Uint8Array(4), { status: 206 })));

        await expect(client.read('a', 16, 4)).resolves.toHaveLength(4);
        expect(fetchMock.mock.calls[0][1]!.headers).toMatchObject({ range: 'bytes=16-19' });
        await expect(client.read('a', 16, 5)).rejects.toMatchObject({ code: 'INCOMPLETE' });
    });

    it('should not mind deleting what is not there', async () => {
        fetchMock.mockResolvedValueOnce(reply({ code: 'NOT_FOUND' }, { status: 404 }));
        await expect(client.delete('a')).resolves.toBeUndefined();

        fetchMock.mockResolvedValueOnce(reply({ code: 'DAMAGED' }, { status: 500 }));
        await expect(client.delete('a')).rejects.toMatchObject({ status: 500, code: 'DAMAGED' });
    });

    it('should list by pages', async () => {
        fetchMock.mockResolvedValueOnce(reply({ data: ['a'], nextPageToken: 'a' }));
        await expect(client.list()).resolves.toStrictEqual({ data: ['a'], next: 'a' });

        fetchMock.mockResolvedValueOnce(reply({ data: ['b'], nextPageToken: null }));
        await expect(client.list('a')).resolves.toStrictEqual({ data: ['b'], next: undefined });
        expect(fetchMock.mock.lastCall![0]).toContain('after=a');
    });

    it('should say when something was saved, and what was written in it', async () => {
        const date = '2026-12-25T10:00:00.000Z';
        const head = (metadata: string) =>
            new Response(null, { headers: { 'x-blob-created-at': date, 'x-blob-metadata': metadata } });

        fetchMock.mockResolvedValueOnce(head('{"app":"vitral"}'));
        await expect(client.info('a')).resolves.toStrictEqual({
            createdAt: new Date(date),
            metadata: { app: 'vitral' },
        });

        fetchMock.mockResolvedValueOnce(head('of someone else'));
        await expect(client.info('a')).resolves.toMatchObject({ metadata: {} });

        fetchMock.mockResolvedValueOnce(new Response(null, { status: 404 }));
        await expect(client.info('a')).rejects.toMatchObject({ code: 'UNKNOWN' });
    });

    it('should return its space', async () => {
        fetchMock.mockResolvedValueOnce(reply({ storedSize: 1, volumeFreeSize: 2 }));
        await expect(client.stats()).resolves.toStrictEqual({ storedSize: 1, volumeFreeSize: 2 });
    });
});
