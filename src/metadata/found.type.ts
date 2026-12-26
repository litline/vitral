import { FileMetadata } from '../package';

import { Patch } from './patch.type';

/** What a file says about itself */
export interface Found {
    metadata: FileMetadata;
    /** What to write over it so it no longer says where it was made. Empty: it does not say it */
    location: Patch[];
}
