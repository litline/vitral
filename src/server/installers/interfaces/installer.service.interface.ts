import { Readable } from 'node:stream';

import { Installer } from '../../../package';

export interface IInstallerService {
    /** The last one of each format */
    list(): Promise<Installer[]>;
    /** Keeps it in Block IO, instead of the one there was of the same format */
    publish(name: string, content: AsyncIterable<Uint8Array>): Promise<Installer>;
    open(name: string): Promise<{ size: number; content: Readable }>;
}
