import { readGrant, signGrant } from './grant-token.function';
import { Grant } from './grant.type';

describe('grant token', () => {
    const grant: Grant = { kind: 'download', user: 'me', blob: 'b', size: 10, partSize: 4, exp: 1000 };
    const token = signGrant(grant, 'secret');

    it('should give back what was signed', () => {
        expect(readGrant(token, 'secret', 999_000)).toStrictEqual(grant);
    });

    it('should refuse it when it is old', () => {
        expect(readGrant(token, 'secret', 1_000_000)).toBeUndefined();
    });

    it.each([
        ['another secret', token, 'other'],
        ['no signature', token.split('.')[0], 'secret'],
        ['nothing', '', 'secret'],
        [
            'another content',
            `${Buffer.from(JSON.stringify({ ...grant, blob: 'x' })).toString('base64url')}.${token.split('.')[1]}`,
            'secret',
        ],
    ])('should refuse %s', (_, value, secret) => {
        expect(readGrant(value, secret, 0)).toBeUndefined();
    });
});
