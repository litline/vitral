/** Answer of Block IO that is not successful */
export class BlockIoError extends Error {
    constructor(
        public readonly status: number,
        /** `NOT_FOUND`, `NO_SPACE`, `DAMAGED`... */
        public readonly code: string,
        reason: string,
    ) {
        super(`Block IO: ${status} ${code} ${reason}`);
        this.name = 'BlockIoError';
    }
}
