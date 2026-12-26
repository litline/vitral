/** What the app says (`native/app/src/commands.rs`) */

export interface IPicked {
    id: string;
    name: string;
    /** Folders where it was, from the one that was chosen */
    path: string;
    size: number;
    /** Milliseconds */
    modified: number;
    type: string;
}

export interface IChosen {
    /** To find them again in another visit */
    roots: string[];
    files: IPicked[];
}

export interface ILinkState {
    alive: boolean;
    /** Without a relay in the middle */
    direct: boolean;
    roundTrip: number | null;
}

/** What the app remembers of what was chosen. It takes the place of the `FileSystemHandle` of a browser */
export interface INativeRoot {
    root: string;
}

export const isRoot = (handle: object): handle is INativeRoot => 'root' in handle;

/** What a phone tells about the transfers */
export interface INotice {
    title: string;
    text: string;
    /** From 0 to 100. Without it, everything has ended */
    percent?: number;
}
