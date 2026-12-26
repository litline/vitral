import { HTTPError } from '../errors/http-error';

/** Names that people write: without spaces around, and only one between words */
export function toName(text: string): string {
    const name = text.trim().replace(/\s+/g, ' ');

    if (!name) {
        throw new HTTPError(400, 'BAD_REQUEST', 'The name is empty');
    }

    return name;
}
