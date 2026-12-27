import { TransferErrorCode } from '../protocol/messages.type';

/** The transfer service said no to a part */
export class PartError extends Error {
    constructor(public readonly code: TransferErrorCode) {
        super(code);
        this.name = 'PartError';
    }
}

/** The connection is not there anymore. The part can go through another one */
export class ConnectionLostError extends Error {
    constructor() {
        super('Connection lost');
        this.name = 'ConnectionLostError';
    }
}

/** The API answered, but the browser and the transfer service can not reach each other */
export class ConnectionBlockedError extends Error {
    constructor() {
        super('No direct connection');
        this.name = 'ConnectionBlockedError';
    }
}

/** Why a transfer stopped, for the screens to explain it */
export type TransferFailure =
    /** It does not exist anymore */
    | 'NOT_FOUND'
    /** The server has no space left */
    | 'NO_SPACE'
    | 'QUOTA_EXCEEDED'
    /** Bigger than what this person can upload */
    | 'FILE_TOO_LARGE'
    | 'STORAGE_FULL'
    /** The session is over, or the permission was taken away */
    | 'NO_ACCESS'
    /** The file of this device can not be read: it was moved or changed */
    | 'UNREADABLE'
    /** This device has no space, or the user closed the file */
    | 'NOT_SAVED'
    | 'UNKNOWN';

/** The ones that the server says by their name */
const KNOWN = ['NOT_FOUND', 'NO_SPACE', 'QUOTA_EXCEEDED', 'FILE_TOO_LARGE', 'STORAGE_FULL'] as const;

export function toFailure(error: unknown): TransferFailure {
    const { code, name, status } = (error ?? {}) as { code?: unknown; name?: string; status?: number };

    if (KNOWN.some((one) => one === code)) {
        return code as TransferFailure;
    }

    if (status === 401 || status === 403) {
        return 'NO_ACCESS';
    }

    if (name === 'NotReadableError' || name === 'NotFoundError') {
        return 'UNREADABLE';
    }

    return name === 'QuotaExceededError' || name === 'NotSavedError' ? 'NOT_SAVED' : 'UNKNOWN';
}
