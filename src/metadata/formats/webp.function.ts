import { BlobReader } from '../blob-reader.class';
import { Found } from '../found.type';

import { readTiff } from './tiff.function';
import { readXmp } from './xmp.function';

export async function readWebp(reader: BlobReader): Promise<Found> {
    const found: Found = { metadata: {}, location: [] };
    let size: Found['metadata'] = {};

    for (let offset = 12; offset + 8 <= reader.size; ) {
        const type = await reader.text(offset, 4);
        const length = (await reader.view(offset + 4, 4)).getUint32(0, true);
        const start = offset + 8;

        if (type === 'VP8X') {
            const view = await reader.view(start, 10);

            size = { width: (view.getUint32(3, true) >>> 8) + 1, height: (view.getUint32(6, true) >>> 8) + 1 };
        } else if (type === 'VP8 ' && !size.width) {
            const view = await reader.view(start, 10);

            size = { width: view.getUint16(6, true) & 0x3fff, height: view.getUint16(8, true) & 0x3fff };
        } else if (type === 'VP8L' && !size.width) {
            const bits = (await reader.view(start, 5)).getUint32(1, true);

            size = { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
        } else if (type === 'EXIF') {
            // Some programs copy it as JPEG has it
            const prefix = (await reader.text(start, 4)) === 'Exif' ? 6 : 0;
            const { metadata, location } = await readTiff(reader, start + prefix);

            Object.assign(found.metadata, metadata);
            found.location.push(...location);
        } else if (type === 'XMP ') {
            found.location.push(...(await readXmp(reader, start, length)).location);
        }

        offset = start + length + (length % 2);
    }

    return { ...found, metadata: { ...found.metadata, ...size } };
}
