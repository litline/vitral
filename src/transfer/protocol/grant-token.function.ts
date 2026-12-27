import { createHmac, timingSafeEqual } from 'node:crypto';

import { Grant } from './grant.type';

const sign = (payload: string, secret: string) => createHmac('sha256', secret).update(payload).digest();

/** Something that whoever has it can not change, and that is only of use until `exp`, in seconds since 1970 */
export function signToken<T extends { exp: number }>(content: T, secret: string): string {
    const payload = Buffer.from(JSON.stringify(content)).toString('base64url');

    return `${payload}.${sign(payload, secret).toString('base64url')}`;
}

/** What it says. Nothing when it was not signed with the secret, or it is old */
export function readToken<T extends { exp: number }>(token: string, secret: string, now = Date.now()): T | undefined {
    const [payload, signature = ''] = token.split('.');
    const expected = sign(payload, secret);
    const received = Buffer.from(signature, 'base64url');

    if (received.length !== expected.length || !timingSafeEqual(received, expected)) {
        return undefined;
    }

    const content = JSON.parse(Buffer.from(payload, 'base64url').toString()) as T;

    return content.exp * 1000 > now ? content : undefined;
}

export const signGrant = (grant: Grant, secret: string) => signToken(grant, secret);
export const readGrant = (token: string, secret: string, now?: number) => readToken<Grant>(token, secret, now);
