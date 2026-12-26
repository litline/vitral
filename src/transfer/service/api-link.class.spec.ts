import { serve } from '@mocks/serve.mock';

import { EHTTPMethod } from '../../server/crosscutting/http-server/enums/http-method.enum';
import { IHTTPRoute } from '../../server/crosscutting/http-server/interfaces';

import { ApiLink, readEvents } from './api-link.class';

const part = { number: 0, blob: 'blob', size: 1, sha256: 'hash' };

describe('ApiLink', () => {
    const route = (method: EHTTPMethod, path: string, action: IHTTPRoute['action']): IHTTPRoute => ({
        method,
        path,
        action,
    });

    it('should listen to the offers, answer them, and connect again when it is lost', async () => {
        const answers: unknown[] = [];
        let connections = 0;
        const { url } = await serve({
            path: '/',
            routes: [
                route(EHTTPMethod.GET, '/offers', (request, response) => {
                    expect(request.headers.authorization).toBe('Bearer secret');
                    connections++;
                    response.write(`:\n\ndata: {"id":"${connections}",`);
                    setTimeout(() => response.end('"user":"ada","sdp":"offer","stunUrls":[]}\n\n'), 10);
                }),
                route(EHTTPMethod.POST, '/answers/:id', (request, response) => {
                    answers.push([request.params['id'], request.body]);
                    response.sendStatus(204);
                }),
            ],
        });
        const link = new ApiLink(url, 'secret', 5);
        const events = {
            onOffer: vi.fn(async () => 'answer'),
            onConnected: vi.fn(),
            onLost: vi.fn(),
        };
        const listening = link.listen(events);

        await vi.waitFor(() => expect(answers.length).toBeGreaterThan(1));
        link.stop();
        await listening;

        expect(answers.slice(0, 2)).toStrictEqual([
            ['1', { sdp: 'answer' }],
            ['2', { sdp: 'answer' }],
        ]);
        expect(events.onOffer).toHaveBeenCalledWith({ id: '1', user: 'ada', sdp: 'offer', stunUrls: [] });
        expect(events.onConnected.mock.calls.length).toBeGreaterThan(1);
        expect(events.onLost).toHaveBeenCalled();
    });

    it('should say if the part was needed', async () => {
        const answer = vi.fn();
        const { url } = await serve({
            path: '/',
            routes: [
                route(EHTTPMethod.POST, '/uploads/:id/parts', (request, response) => {
                    expect(request.body).toStrictEqual(part);
                    const [status, body] = answer();
                    response.status(status).json(body);
                }),
            ],
        });
        const link = new ApiLink(url, 'secret');

        answer.mockReturnValueOnce([200, { needed: true }]);
        await expect(link.store('upload', part)).resolves.toBe(true);
        answer.mockReturnValueOnce([200, { needed: false }]);
        await expect(link.store('upload', part)).resolves.toBe(false);
        answer.mockReturnValueOnce([404, {}]);
        await expect(link.store('upload', part)).resolves.toBeUndefined();
        answer.mockReturnValueOnce([500, {}]);
        await expect(link.store('upload', part)).rejects.toThrow('did not take');
    });

    it('should keep the half of an event for later', () => {
        expect(readEvents(':\n\ndata: {"id":"1"}\n\ndata: {"i')).toStrictEqual({
            offers: [{ id: '1' }],
            rest: 'data: {"i',
        });
    });
});
