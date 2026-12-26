import { VitralFile } from '../../../package';

import { IFileFacts } from '../picker/file-key.function';
import { Remembered } from '../picker/picked-file.interface';
import { IUploadPlan } from '../upload-transfer.class';

interface IRecord {
    id: string;
    /** Someone else can use the same browser */
    user: string;
    /** When it was last written */
    at: number;
}

export interface IUploadEntry extends IFileFacts {
    plan?: IUploadPlan;
    removeLocation?: boolean;
}

/** Files that were chosen at once, and have not arrived yet */
export interface IUploadRecord extends IRecord {
    kind: 'upload';
    handles: Remembered[];
    entries: IUploadEntry[];
}

/** Its id is the one of the copy in the private storage */
export interface IDownloadRecord extends IRecord {
    kind: 'download';
    file: VitralFile;
    partSize: number;
    done: number[];
}

export type MemoryRecord = IDownloadRecord | IUploadRecord;
