import { Patch } from '../../metadata/patch.type';

import { IDownloadStore } from './stores/download-store.interface';

export interface IPartRequest {
    token: string;
    part: number;
    /** Called with the bytes that have just passed */
    onBytes(bytes: number): void;
}

/** Where the bytes of a part are */
export interface IPartSource {
    file: File;
    offset: number;
    length: number;
    /** What is written over them before they leave */
    patches: Patch[];
}

/** Where the bytes of a part go */
export interface IPartTarget {
    store: IDownloadStore;
    offset: number;
    length: number;
}

/** A way to the transfer service. One part at a time */
export interface IConnection {
    get(request: IPartRequest, length: number): Promise<Uint8Array<ArrayBuffer>>;
    put(request: IPartRequest, data: Uint8Array<ArrayBuffer>): Promise<void>;
    /** In the app, instead of `put` and `get`: between the file and the network, without passing through the page */
    sendFile?(request: IPartRequest, source: IPartSource): Promise<void>;
    saveFile?(request: IPartRequest, target: IPartTarget): Promise<void>;
    /** Milliseconds a message takes to go and come back, if it is known */
    roundTrip(): Promise<number | undefined>;
    close(): void;
}
