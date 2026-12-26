import { Download, FilePage, FilesQuery, FilesUpdate } from '../../../package';

/** Always the ones of the user: the file of someone else does not exist */
export interface IFileService {
    list(userId: string, query: FilesQuery): Promise<FilePage>;
    /** They are left prepared. They can also be uploads that have not finished */
    update(userId: string, changes: FilesUpdate): Promise<void>;
    download(userId: string, id: string): Promise<Download>;
}
