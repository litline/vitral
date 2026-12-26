/** Where the parts of a download are put together */
export interface IDownloadStore {
    /** It can be opened again in another visit, with what it had */
    readonly id?: string;
    /** It is a copy of the browser, that has to be deleted when the user has the file */
    readonly copy?: boolean;
    /** What was saved is lost */
    readonly broken?: boolean;
    /** Whether it can take that part already. Without it, they can arrive in any order */
    accepts?(part: number): boolean;
    /** It can take more */
    onRoom?: () => void;
    onBroken?: (error: unknown) => void;
    /** Resolves when it is safe */
    write(part: number, offset: number, data: Uint8Array<ArrayBuffer>): Promise<void>;
    /** Every part is there: the file is given to the user */
    finish(): Promise<void>;
    discard(): Promise<void>;
}

/** The place where the file was going to is not there anymore */
export class NotSavedError extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'NotSavedError';
    }
}
