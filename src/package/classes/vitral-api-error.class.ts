/** Answer of the API that is not successful */
export class VitralApiError extends Error {
    constructor(
        public readonly status: number,
        /** What went wrong, in English. Present when the API explains it */
        public readonly reason?: string,
    ) {
        super(`Error vitral: ${status}${reason ? ` ${reason}` : ''}`);
        this.name = 'VitralApiError';
    }
}
