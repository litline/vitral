export interface ICleaningService {
    /** Uploads nobody has continued, and blobs that belong to nothing */
    run(): Promise<void>;
}
