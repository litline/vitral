import { createHmac, timingSafeEqual } from 'node:crypto';

import { Grant } from './grant.type';

const sign = (payload: string, secret: string) => createHmac('sha256', secret).update(payload).digest();

export function signGrant(grant: Grant, secret: string): string {
    const payload = Buffer.from(JSON.stringify(grant)).toString('base64url');

    return `${payload}.${sign(payload, secret).toString('base64url')}`;
}

/** What it lets do. Nothing when it was not signed with the secret, or it is old */
export function readGrant(token: string, secret: string, now = Date.now()): Grant | undefined {
    const [payload, signature = ''] = token.split('.');
    const expected = sign(payload, secret);
    const received = Buffer.from(signature, 'base64url');

    if (received.length !== expected.length || !timingSafeEqual(received, expected)) {
        return undefined;
    }

    const grant = JSON.parse(Buffer.from(payload, 'base64url').toString()) as Grant;

    return grant.exp * 1000 > now ? grant : undefined;
}
