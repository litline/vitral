import { cookie, readCookie } from './cookies.function';
import { safePath } from './safe-path.function';
import { toUser } from './to-user.function';

describe('safePath', () => {
    it.each([
        ['/admin?tab=people', '/admin?tab=people'],
        ['/', '/'],
        ['https://evil.example', '/'],
        ['//evil.example/a', '/'],
        ['/\\evil.example', '/'],
        ['/\t/evil.example', '/'],
        ['javascript:alert(1)', '/'],
        [undefined, '/'],
        [['/a'], '/'],
    ])('should turn %j into %s', (path, expected) => {
        expect(safePath(path)).toBe(expected);
    });
});

describe('readCookie', () => {
    it('should find the one with that exact name', () => {
        const header = 'other=1; not_vitral=2; vitral=a%20b';

        expect(readCookie(header, 'vitral')).toBe('a b');
        expect(readCookie(header, 'tral')).toBeUndefined();
        expect(readCookie(undefined, 'vitral')).toBeUndefined();
    });
});

describe('cookie', () => {
    it('should tie it to the host only with HTTPS', () => {
        expect(cookie('a', 'https://vitral.example', 1)).toMatchObject({
            name: '__Host-a',
            options: { secure: true, httpOnly: true, sameSite: 'lax' },
        });
        expect(cookie('a', 'http://localhost', 1)).toMatchObject({ name: 'a', options: { secure: false } });
    });
});

describe('toUser', () => {
    it.each([
        [{ name: ' Ada ', email: 'ada@example.com' }, 'Ada'],
        [{ preferred_username: 'ada', email: 'ada@example.com' }, 'ada'],
        [{ name: '', email: 'ada@example.com' }, 'ada@example.com'],
        [{}, 'id'],
    ])('should take the name of %j', (claims, name) => {
        expect(toUser({ sub: 'id', ...claims })).toStrictEqual({
            id: 'id',
            name,
            email: (claims as { email?: string }).email,
        });
    });
});
