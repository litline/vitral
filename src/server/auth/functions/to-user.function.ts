import { IUser } from '../../people';

const text = (value: unknown) => (typeof value === 'string' && value.trim() ? value.trim() : undefined);

/** Bia gives what the account has: a name, an username, an email or nothing */
export function toUser(claims: Record<string, unknown>): IUser {
    const id = String(claims['sub']);
    const email = text(claims['email']);

    return { id, name: text(claims['name']) ?? text(claims['preferred_username']) ?? email ?? id, email };
}
