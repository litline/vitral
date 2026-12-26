import { BlobReader } from '../blob-reader.class';
import { Found } from '../found.type';
import { crc32 } from '../functions/crc32.function';
import { applyPatches } from '../functions/patches.function';
import { Patch } from '../patch.type';

import { readTiff } from './tiff.function';
import { readXmp } from './xmp.function';

const XMP = 'XML:com.adobe.xmp\0';

export async function readPng(reader: BlobReader): Promise<Found> {
    const found: Found = { metadata: {}, location: [] };
    let size: Found['metadata'] = {};

    for (let offset = 8; offset + 12 <= reader.size; ) {
        const length = (await reader.view(offset, 4)).getUint32(0);
        const type = await reader.text(offset + 4, 4);
        const start = offset + 8;
        let location: Patch[] = [];

        if (type === 'IHDR') {
            const view = await reader.view(start, 8);

            size = { width: view.getUint32(0), height: view.getUint32(4) };
        } else if (type === 'eXIf') {
            const exif = await readTiff(reader, start);

            Object.assign(found.metadata, exif.metadata);
            ({ location } = exif);
        } else if (type === 'iTXt' && (await reader.text(start, Math.min(length, XMP.length))) === XMP) {
            ({ location } = await readXmp(reader, start, length));
        }

        if (location.length) {
            found.location.push(...location, await sum(reader, offset + 4, length + 4, location));
        }

        offset = start + length + 4;
    }

    return { ...found, metadata: { ...found.metadata, ...size } };
}

async function sum(reader: BlobReader, offset: number, length: number, patches: Patch[]): Promise<Patch> {
    const data = (await reader.read(offset, length)).slice();
    const bytes = new Uint8Array(4);

    applyPatches(data, offset, patches);
    new DataView(bytes.buffer).setUint32(0, crc32(data));

    return { offset: offset + length, bytes };
}
