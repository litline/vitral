import { inject, InjectionToken } from '@angular/core';

import { Download } from '@package';

import { CommonTokens } from '@common/common.tokens';

import type { IPermissions } from '../../../transfer/browser/zip-transfer.class';

/** Who gives the permissions to move files: the API with an account, or the one of a link */
export interface ITransferSource {
    download(fileId: string): Promise<Download>;
    /** For many files at once, to give them in a ZIP */
    downloads?(fileIds: string[]): Promise<IPermissions>;
    /** Gives an offer of WebRTC and takes the answer */
    connect(sdp: string): Promise<string>;
    stunUrls(): Promise<string[]>;
    /** The most at once. Without it, the ones of whoever has an account */
    connections?: number;
    /** There is no screen of transfers */
    inPlace?: boolean;
}

export const TRANSFER_SOURCE = new InjectionToken<ITransferSource>('TRANSFER_SOURCE', {
    providedIn: 'root',
    factory: () => {
        const { connections, files } = inject(CommonTokens.API);

        return {
            download: (id) => files.download(id),
            connect: async (sdp) => (await connections.connect(sdp)).sdp,
            stunUrls: async () => (await connections.settings()).stunUrls,
        };
    },
});
