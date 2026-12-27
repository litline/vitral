import { Shared, SharedDownload, SharedDownloads } from '../../../package';

/** For whoever has a link, without an account. What can not be opened is never told apart: it is not there */
export interface ISharedService {
    /** With the pass of before, it is not counted again */
    open(id: string, secret: string, password?: string, pass?: string): Promise<Shared>;
    download(id: string, fileId: string, pass: string): Promise<SharedDownload>;
    /** All of them or none, in the same order */
    downloads(id: string, fileIds: string[], pass: string): Promise<SharedDownloads>;
    connect(id: string, pass: string, sdp: string): Promise<string>;
}
