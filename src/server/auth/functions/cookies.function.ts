import { CookieOptions } from 'express';

/** Value of a cookie of the request */
export function readCookie(header: string | undefined, name: string): string | undefined {
    const found = header
        ?.split(';')
        .map((part) => part.trim())
        .find((part) => part.startsWith(`${name}=`));

    return found && decodeURIComponent(found.slice(name.length + 1));
}

/**
 * Name and options of our cookies. With HTTPS the prefix `__Host-` makes the browser refuse the ones written by another
 * subdomain, which could put someone in the session of another person
 */
export function cookie(name: string, publicUrl: string, maxAge: number): { name: string; options: CookieOptions } {
    const secure = publicUrl.startsWith('https:');

    return {
        name: secure ? `__Host-${name}` : name,
        options: { httpOnly: true, sameSite: 'lax', secure, path: '/', maxAge },
    };
}
