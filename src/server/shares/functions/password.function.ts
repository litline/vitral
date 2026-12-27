import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';

const LENGTH = 32;

/** Out of the main thread: it is slow on purpose */
const derive = (password: string, salt: Buffer) =>
    new Promise<Buffer>((resolve, reject) =>
        scrypt(password.normalize('NFC'), salt, LENGTH, (error, key) => (error ? reject(error) : resolve(key))),
    );

export async function hashPassword(password: string): Promise<string> {
    const salt = randomBytes(16);

    return `${salt.toString('base64')}.${(await derive(password, salt)).toString('base64')}`;
}

export async function checkPassword(password: string, hash: string): Promise<boolean> {
    const [salt, key] = hash.split('.').map((part) => Buffer.from(part, 'base64'));

    return timingSafeEqual(await derive(password, salt), key);
}
