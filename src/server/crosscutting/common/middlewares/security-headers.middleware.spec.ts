import { getRequest } from '@mocks/request.mock';
import { getResponse } from '@mocks/response.mock';

import { SecurityHeaders } from './security-headers.middleware';

describe('SecurityHeaders', () => {
    describe('SecurityHeaders handle', () => {
        it('should forbid to frame the page', () => {
            const response = getResponse();
            const next = vi.fn();

            new SecurityHeaders().handle(getRequest({ path: '/login' }), response, next);

            expect(response.header).toHaveBeenCalledWith('Content-Security-Policy', "frame-ancestors 'none'");
            expect(response.header).toHaveBeenCalledWith('X-Frame-Options', 'DENY');
            expect(next).toHaveBeenCalledOnce();
        });

        it('should not store screens nor api responses', () => {
            const response = getResponse();

            new SecurityHeaders().handle(getRequest({ path: '/api/me' }), response, vi.fn());

            expect(response.header).toHaveBeenCalledWith('Cache-Control', 'no-store');
        });

        it('should allow to cache static files', () => {
            const response = getResponse();

            new SecurityHeaders().handle(getRequest({ path: '/main.js' }), response, vi.fn());

            expect(response.header).not.toHaveBeenCalledWith('Cache-Control', expect.anything());
        });

        it.each([
            ['/s/id', true],
            ['/claims/id', true],
            ['/shares', false],
            ['/', false],
        ])('should keep the links out of the search engines: %s', (path, hidden) => {
            const response = getResponse();

            new SecurityHeaders().handle(getRequest({ path }), response, vi.fn());

            const headers = vi.mocked(response.header).mock.calls.map(([name]) => String(name));
            expect(headers.includes('X-Robots-Tag')).toBe(hidden);
        });
    });
});
