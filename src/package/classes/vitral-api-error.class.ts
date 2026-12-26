/** Answer of the API that is not successful */
export class VitralApiError extends Error {
    constructor(
        public readonly status: number,
        /** What went wrong, in English. Present when the API explains it */
        public readonly reason?: string,
        /** What went wrong, for the code: `QUOTA_EXCEEDED`, `NOT_FOUND`... */
        public readonly code?: string,
    ) {
        super(`Error vitral: ${status}${reason ? ` ${reason}` : ''}`);
        this.name = 'VitralApiError';
    }
}
