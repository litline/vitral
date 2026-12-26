export interface IPickedFile {
    file: File;
    /** Folders where it was, from the one that was chosen: `Fotos/Roma`. Nothing when it was chosen alone */
    path: string;
}

export interface IPicked {
    files: IPickedFile[];
    /** To read them again in another visit. Only Chrome and Edge give them */
    handles: FileSystemHandle[];
}
