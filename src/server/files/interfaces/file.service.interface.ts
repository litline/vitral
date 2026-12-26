import { Download, FilePage } from '../../../package';

/** Always the ones of the user: the file of someone else does not exist */
export interface IFileService {
    list(userId: string, query: { after?: string; limit?: number }): Promise<FilePage>;
    delete(userId: string, id: string): Promise<void>;
    download(userId: string, id: string): Promise<Download>;
}
