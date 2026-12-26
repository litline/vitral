import { Upload } from '@package';

import { fileKey } from '../../../transfer/browser/picker/file-key.function';

/** An upload of the API, to compare it with a file of this device */
export const uploadKey = ({ path, originalName, size, modifiedAt }: Upload) =>
    fileKey({ path, name: originalName, size, modifiedAt: modifiedAt ? Date.parse(modifiedAt) : NaN });
