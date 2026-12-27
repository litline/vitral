import { Download, FilePage, FilesQuery, FilesSearch, FilesUpdate } from '../../../package';

export interface IDownloadOptions {
    /** Who is going to download it (`currentActor`) */
    actor: string;
    partSize: number;
}

/** Always the ones of the user: the file of someone else does not exist */
export interface IFileService {
    list(userId: string, query: FilesQuery & Partial<FilesSearch>): Promise<FilePage>;
    /** They are left prepared. They can also be uploads that have not finished */
    update(userId: string, changes: FilesUpdate): Promise<void>;
    download(userId: string, id: string, how: IDownloadOptions): Promise<Download>;
}
