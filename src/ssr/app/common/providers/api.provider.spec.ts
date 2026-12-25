import { TestBed } from '@angular/core/testing';

import { CommonTokens } from '../common.tokens';

import { provideApi } from './api.provider';

describe('provideApi', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('should call the server of the page', async () => {
        const fetchMock = vi.fn().mockResolvedValue(new Response('{}', { status: 200 }));
        vi.stubGlobal('fetch', fetchMock);
        TestBed.configureTestingModule({ providers: [provideApi()] });

        await TestBed.inject(CommonTokens.API).healthCheck();

        expect((fetchMock.mock.lastCall?.[0] as Request).url).toBe(`${location.origin}/health-check`);
    });
});
