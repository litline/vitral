import { Shared, SharedDownload } from '../../../package';

/** For whoever has a link, without an account. What can not be opened is never told apart: it is not there */
export interface ISharedService {
    open(id: string, secret: string, password?: string): Promise<Shared>;
    download(id: string, fileId: string, pass: string): Promise<SharedDownload>;
    connect(id: string, pass: string, sdp: string): Promise<string>;
}
