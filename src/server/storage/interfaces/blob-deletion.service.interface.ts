import { IDatabase } from '../../crosscutting/database';

export interface IBlobDeletionService {
    /**
     * Notes blobs to delete, in the same transaction that forgets them. They are deleted afterwards: if it was done
     * before and the transaction failed, a file would point to nothing
     */
    add(transaction: IDatabase, blobIds: string[]): Promise<void>;
    /** Deletes the ones that are due. Returns how many */
    run(): Promise<number>;
}
