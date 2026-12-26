/** What the API lets a browser do in the transfer service. The service has no database: it only trusts this */
export type Grant = ConnectGrant | DownloadGrant | UploadGrant;

/** To connect with the service of the app, and only from the device that asked for it */
export interface ConnectGrant {
    kind: 'connect';
    user: string;
    /** Its public key */
    endpoint: string;
    exp: number;
}

interface IGrant {
    /** Who asked for it */
    user: string;
    /** Bytes of the file */
    size: number;
    partSize: number;
    /** Until when, in seconds since 1970 */
    exp: number;
}

export interface DownloadGrant extends IGrant {
    kind: 'download';
    blob: string;
}

export interface UploadGrant extends IGrant {
    kind: 'upload';
    upload: string;
}
