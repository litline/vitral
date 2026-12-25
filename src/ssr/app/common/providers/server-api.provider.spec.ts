import { REQUEST } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { CommonTokens } from '../common.tokens';

import { provideServerApi } from './server-api.provider';

describe('provideServerApi', () => {
    const fetchMock = vi.fn();
    const call = async (incoming: unknown) => {
        TestBed.configureTestingModule({
            providers: [provideServerApi(), { provide: REQUEST, useValue: incoming }],
        });
        await TestBed.inject(CommonTokens.API).healthCheck();

        return fetchMock.mock.lastCall?.[0] as Request;
    };

    beforeEach(() => {
        fetchMock.mockResolvedValue(new Response('{}', { status: 200 }));
        vi.stubGlobal('fetch', fetchMock);
    });

    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('should work without a request', async () => {
        const request = await call(null);

        expect(request.headers.has('cookie')).toBe(false);
    });

    it('should call our own api with the cookies of the user', async () => {
        const request = await call({ headers: new Headers({ cookie: 'session=1' }) });

        expect(request.url).toMatch(/^http:\/\/localhost:\d+\/health-check$/);
        expect(request.headers.get('cookie')).toBe('session=1');
    });
});
