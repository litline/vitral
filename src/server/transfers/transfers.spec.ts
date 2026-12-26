import { getLoggerService } from '@mocks/logger-service.mock';
import { ADA } from '@mocks/database.mock';
import { getGuard, serve } from '@mocks/serve.mock';

import { readGrant } from '../../transfer/protocol/grant-token.function';
import { NODE_LIFE } from '../../transfer/protocol/link.type';
import { ApiLink } from '../../transfer/service/api-link.class';

import { notFound } from '../crosscutting/common/errors/http-error';

import { ConnectionsController } from './controllers/connections.controller';
import { LinkController } from './controllers/link.controller';
import { ConnectionService } from './services/connection.service';

const stunUrls = ['stun:example.com'];
const appUrl = 'https://example.com/app';
const part = { number: 0, blob: 'a'.repeat(32), size: 1, sha256: 'b'.repeat(64) };
const upload = 'cccccccc-0000-4000-8000-000000000001';

describe('Connections', () => {
    let connections: ConnectionService;
    let browser: Awaited<ReturnType<typeof serve>>;
    let internal: Awaited<ReturnType<typeof serve>>;
    const addPart = vi.fn();

    beforeEach(async () => {
        connections = new ConnectionService({ stunUrls, transferSecret: 'secret' });
        browser = await serve(new ConnectionsController(connections, { stunUrls, appUrl }, getGuard()));
        internal = await serve(
            new LinkController(connections, { addPart }, { transferSecret: 'secret' }, getLoggerService()),
        );
    });

    it('should put a browser in contact with the transfer service', async () => {
        const link = new ApiLink(internal.url, 'secret', 5);
        const onOffer = vi.fn(async () => 'answer' as string | undefined);
        await expect(browser.call('GET', '/connections')).resolves.toMatchObject({
            body: { available: false, stunUrls, appUrl },
        });

        const listening = link.listen({ onOffer, onConnected: () => {}, onLost: () => {} });
        await vi.waitFor(() => expect(connections.available).toBe(true));

        await expect(browser.call('POST', '/connections', { sdp: 'offer' })).resolves.toMatchObject({
            status: 200,
            body: { sdp: 'answer' },
        });
        expect(onOffer).toHaveBeenCalledWith({ id: expect.any(String), user: ADA, sdp: 'offer', stunUrls });

        // Too many
        onOffer.mockResolvedValue(undefined);
        await expect(browser.call('POST', '/connections', { sdp: 'offer' })).resolves.toMatchObject({ status: 503 });

        link.stop();
        await listening;
        await vi.waitFor(() => expect(connections.available).toBe(false));
        await expect(browser.call('POST', '/connections', { sdp: 'offer' })).resolves.toMatchObject({ status: 503 });
    });

    it('should use the last service that arrived, while one is replaced', async () => {
        const answer = (sdp: string) => vi.fn(({ id }: { id: string }) => connections.answer(id, sdp));
        const detachOld = connections.attach(answer('old'));
        const detachNew = connections.attach(answer('new'));

        await expect(connections.connect(ADA, 'offer')).resolves.toBe('new');
        detachNew();
        detachNew();
        await expect(connections.connect(ADA, 'offer')).resolves.toBe('old');
        detachOld();
        expect(connections.available).toBe(false);
    });

    it('should not wait for ever', async () => {
        vi.useFakeTimers();
        connections.attach(() => {});
        const connecting = connections.connect(ADA, 'offer');
        const refused = expect(connecting).rejects.toMatchObject({ status: 503 });

        await vi.advanceTimersByTimeAsync(10_000);
        await refused;
        vi.useRealTimers();
    });

    it('should tell the app where its service is, while it is there', async () => {
        const endpoint = 'e'.repeat(64);
        const node = { id: 'a'.repeat(64), relay: 'https://relay/', addresses: ['1.2.3.4:5'], relays: [] };
        const announce = (body: object, token = 'secret') =>
            fetch(`${internal.url}/node`, {
                method: 'PUT',
                headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
                body: JSON.stringify(body),
            });

        await expect(browser.call('POST', '/connections/node', { endpoint })).resolves.toMatchObject({ status: 503 });
        await expect(announce(node, 'other')).resolves.toMatchObject({ status: 401 });
        await expect(announce({ ...node, id: 'me' })).resolves.toMatchObject({ status: 400 });
        await expect(announce(node)).resolves.toMatchObject({ status: 204 });

        const { status, body } = await browser.call('POST', '/connections/node', { endpoint });
        expect(status).toBe(200);
        expect(body).toStrictEqual({ ...node, ticket: expect.any(String) });
        expect(readGrant((body as { ticket: string }).ticket, 'secret')).toMatchObject({
            kind: 'connect',
            user: ADA,
            endpoint,
        });
        await expect(browser.call('POST', '/connections/node', { endpoint: 'x' })).resolves.toMatchObject({
            status: 400,
        });

        // It has been silent for too long
        vi.spyOn(Date, 'now').mockReturnValue(Date.now() + NODE_LIFE + 1);
        expect(() => connections.access(ADA, endpoint)).toThrow();
        vi.restoreAllMocks();
    });

    it('should note the parts', async () => {
        const link = new ApiLink(internal.url, 'secret');

        addPart.mockResolvedValueOnce(true);
        await expect(link.store(upload, part)).resolves.toBe(true);
        expect(addPart).toHaveBeenCalledWith(upload, part);
        addPart.mockRejectedValueOnce(notFound('Upload'));
        await expect(link.store(upload, part)).resolves.toBeUndefined();
        await expect(link.store(upload, { ...part, blob: '../a' })).rejects.toThrow();
    });

    it.each(['another', ''])('should refuse the secret "%s"', async (secret) => {
        const headers = { authorization: `Bearer ${secret}` };
        await expect(internal.call('GET', '/offers', undefined, headers)).resolves.toMatchObject({ status: 401 });

        // Without configuring one nobody enters
        const open = await serve(
            new LinkController(connections, { addPart }, { transferSecret: '' }, getLoggerService()),
        );
        await expect(open.call('GET', '/offers', undefined, headers)).resolves.toMatchObject({ status: 401 });
    });
});
