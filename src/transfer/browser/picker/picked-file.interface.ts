import { INativeRoot } from '../../app/native.types';

export interface IPickedFile {
    file: File;
    /** Folders where it was, from the one that was chosen: `Fotos/Roma`. Nothing when it was chosen alone */
    path: string;
}

/** With what they are read again in another visit: the ones of the browser, or the ones of the app */
export type Remembered = FileSystemHandle | INativeRoot;

export interface IPicked {
    files: IPickedFile[];
    /** To read them again in another visit. Only Chrome, Edge and the app give them */
    handles: Remembered[];
}
