import { VitralApiClient } from './vitral-api-client.class';
import { VitralApiError } from './vitral-api-error.class';

const BASE_URL = 'https://vitral.test';

describe('VitralApiClient', () => {
    const fetchMock = vi.fn();
    const answer = (status: number, body?: object) =>
        fetchMock.mockResolvedValue(new Response(body && JSON.stringify(body), { status }));
    const lastRequest = () => fetchMock.mock.calls.at(-1)![0] as Request;

    beforeEach(() => {
        vi.stubGlobal('fetch', fetchMock);
    });

    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('should return what the API answers', async () => {
        const health = { code: 200, timestamp: '2026-12-25T00:00:00.000Z', uptime: 1 };
        answer(200, health);

        await expect(new VitralApiClient(BASE_URL).healthCheck()).resolves.toStrictEqual(health);
        expect(lastRequest().url).toBe(`${BASE_URL}/health-check`);
        expect(lastRequest().headers.has('cookie')).toBe(false);
    });

    it('should send the cookie of the user from a server', async () => {
        answer(200, {});

        await new VitralApiClient(BASE_URL, { cookie: 'session=1' }).healthCheck();

        expect(lastRequest().headers.get('cookie')).toBe('session=1');
    });

    it('should ask for a token before each call, and say for whom it is', async () => {
        const token = vi.fn().mockResolvedValueOnce('one').mockReturnValueOnce('two');
        const client = new VitralApiClient(BASE_URL, { token });

        answer(200, {});
        await client.files.download('id', 65_536);
        expect(lastRequest().url).toBe(`${BASE_URL}/api/files/id/download?partSize=65536`);
        expect(lastRequest().headers.get('authorization')).toBe('Bearer one');
        expect(lastRequest().headers.has('on-behalf-of')).toBe(false);

        answer(200, {});
        await client.onBehalfOf('ana').files.search({ rule: { all: [], none: [{ tag: 1 }] } });
        expect(lastRequest().headers.get('authorization')).toBe('Bearer two');
        expect(lastRequest().headers.get('on-behalf-of')).toBe('ana');
    });

    it('should reject with the status and the reason', async () => {
        answer(500, { code: 'INTERNAL_SERVER_ERROR', message: 'An error occurred', reason: 'Broken' });

        const error = await new VitralApiClient(BASE_URL).healthCheck().catch((reason) => reason);

        expect(error).toBeInstanceOf(VitralApiError);
        expect(error).toMatchObject({ status: 500, reason: 'Broken' });
    });

    it('should reject answers without body', async () => {
        answer(502);

        await expect(new VitralApiClient(BASE_URL).healthCheck()).rejects.toMatchObject({ status: 502, reason: undefined });
    });
});
