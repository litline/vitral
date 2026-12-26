import { BaseError } from './base-error';

/** Thrown anywhere below a controller, it is answered as it is (`ErrorHandler`) */
export class HTTPError extends Error {
    constructor(
        public readonly status: number,
        public readonly code: string,
        /** What went wrong, for who called */
        public readonly reason: string,
    ) {
        super(reason);
        this.name = 'HTTPError';
    }

    public toBody() {
        return new BaseError(this.message, this.code, this.reason);
    }
}

export const notFound = (what: string) => new HTTPError(404, 'NOT_FOUND', `${what} not found`);
export const conflict = (code: string, reason: string) => new HTTPError(409, code, reason);
export const unavailable = (what: string) => new HTTPError(503, 'UNAVAILABLE', `${what} does not answer`);
