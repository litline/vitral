import { Upload, UploadCreate, UploadsKnown, VitralFile } from '../../../package';

/** A part that the transfer service has already saved in Block IO */
export interface IUploadPart {
    number: number;
    blob: string;
    size: number;
    sha256: string;
}

/** `actor` is who sends the parts (`currentActor`). Without it, the user */
export interface IUploadService {
    /** Reserves its space. If the same file was left halfway, goes on with it */
    create(userId: string, file: UploadCreate, actor?: string): Promise<Upload>;
    /** Positions of the files that are already in Vitral, out of the trash */
    known(userId: string, files: UploadsKnown['files']): Promise<number[]>;
    list(userId: string, actor?: string): Promise<Upload[]>;
    get(userId: string, id: string, actor?: string): Promise<Upload>;
    cancel(userId: string, id: string): Promise<void>;
    /** Joins the parts in a file. Doing it again answers the same file */
    complete(userId: string, id: string): Promise<VitralFile>;
    /** Notes a part. `false`: it was already here, and this blob is not needed */
    addPart(id: string, part: IUploadPart): Promise<boolean>;
}
