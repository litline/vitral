import { BlobReader } from '../blob-reader.class';
import { Found } from '../found.type';

import { readMp4 } from './mp4.function';
import { readTiff } from './tiff.function';
import { readXmp } from './xmp.function';

const EXIF = 'Exif\0\0';
const XMP = 'http://ns.adobe.com/xap/1.0/\0';
/** The four letters of the first box of a video */
const VIDEO = [0x66, 0x74, 0x79, 0x70];
/** A photo with a video behind takes a few MB */
const LONGEST = 128 * 1024 * 1024;

export async function readJpeg(reader: BlobReader): Promise<Found> {
    const found: Found = { metadata: {}, location: [] };
    let size: Found['metadata'] = {};
    let motion = false;
    let offset = 2;

    while (offset + 4 <= reader.size) {
        const view = await reader.view(offset, 4);
        const marker = view.getUint8(1);

        // Filling before a marker
        if (view.getUint8(0) === 0xff && marker === 0xff) {
            offset++;
            continue;
        }

        // The image starts, or this is not a marker
        if (view.getUint8(0) !== 0xff || marker === 0xda || marker === 0xd9) {
            break;
        }

        const start = offset + 4;
        const length = view.getUint16(2) - 2;

        if (marker === 0xe1) {
            const name = await reader.text(start, Math.min(length, XMP.length));

            if (name.startsWith(EXIF)) {
                const { metadata, location } = await readTiff(reader, start + EXIF.length);

                Object.assign(found.metadata, metadata);
                found.location.push(...location);
            } else if (name === XMP) {
                const xmp = await readXmp(reader, start + XMP.length, length - XMP.length);

                found.location.push(...xmp.location);
                motion ||= xmp.motion;
            }
        } else if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
            const frame = await reader.view(start, 5);

            size = { height: frame.getUint16(1), width: frame.getUint16(3) };
        }

        offset = start + length;
    }

    // Samsung writes it at the end, with these letters
    motion ||= reader.size > 4 && (await reader.text(reader.size - 4, 4)) === 'SEFT';

    if (motion && reader.size < LONGEST) {
        found.location.push(...(await readVideoBehind(reader, offset)));
    }

    return { ...found, metadata: { ...found.metadata, ...size } };
}

/** The video of a photo with movement also says where it was recorded */
async function readVideoBehind(reader: BlobReader, from: number) {
    const bytes = await reader.read(from, reader.size - from);

    for (let index = bytes.indexOf(VIDEO[0], 4); index >= 0; index = bytes.indexOf(VIDEO[0], index + 1)) {
        if (VIDEO.every((letter, position) => bytes[index + position] === letter)) {
            const video = await readMp4(reader, from + index - 4).catch(() => undefined);

            if (video) {
                return video.location;
            }
        }
    }

    return [];
}
