import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes } from 'node:crypto';

const CIPHER = 'aes-256-gcm';
const NONCE = 12;
const TAG = 16;

/** One key for each thing, out of the only secret of the server */
const keyFor = (purpose: string, secret: string) =>
    Buffer.from(hkdfSync('sha256', secret, '', `vitral ${purpose}`, 32));

/** What goes behind the `#` of an address: nobody can guess it */
export const newKey = () => randomBytes(24).toString('base64url');

/** Enough for something that nobody can guess. Passwords need `hashPassword` */
export const hashKey = (key: string) => createHash('sha256').update(key).digest('hex');

/** Signs the passes of whoever has opened a link */
export const passSecret = (secret: string) => keyFor('share pass', secret).toString('hex');

/** So reading the database does not open any link */
export function seal(text: string, secret: string): string {
    const nonce = randomBytes(NONCE);
    const cipher = createCipheriv(CIPHER, keyFor('share link', secret), nonce);

    return Buffer.concat([nonce, cipher.update(text, 'utf8'), cipher.final(), cipher.getAuthTag()]).toString('base64');
}

/** Nothing when the secret of the server is another one now */
export function unseal(sealed: string, secret: string): string | undefined {
    const data = Buffer.from(sealed, 'base64');

    try {
        const decipher = createDecipheriv(CIPHER, keyFor('share link', secret), data.subarray(0, NONCE));
        decipher.setAuthTag(data.subarray(-TAG));

        return Buffer.concat([decipher.update(data.subarray(NONCE, -TAG)), decipher.final()]).toString('utf8');
    } catch {
        return undefined;
    }
}
