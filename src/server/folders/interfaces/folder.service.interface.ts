import { Folder, FolderCreate, FolderUpdate, Library } from '../../../package';

/** Always the ones of the user */
export interface IFolderService {
    list(userId: string): Promise<Library>;
    create(userId: string, folder: FolderCreate): Promise<Folder>;
    update(userId: string, id: string, changes: FolderUpdate): Promise<void>;
    /** Also its subfolders. Not when another one names them */
    delete(userId: string, id: string): Promise<void>;
    /**
     * Condition in SQL over a file to be in a folder or, without one, to be in none. Its values are added to `params`
     */
    condition(userId: string, id: string | undefined, params: unknown[]): Promise<string>;
}
