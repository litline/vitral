import { FileMetadata } from '../../package';

import { BlobReader } from '../blob-reader.class';
import { Found } from '../found.type';
import { zeros } from '../functions/patches.function';
import { toCamera, toLocalDate } from '../functions/values.function';

import { readXmp } from './xmp.function';

/** Bytes of each type of value */
const SIZES = [0, 1, 1, 2, 4, 8, 1, 1, 2, 4, 8, 4, 8];

const MAKE = 0x010f;
const MODEL = 0x0110;
const DATE = 0x0132;
const XMP = 0x02bc;
const EXIF = 0x8769;
const GPS = 0x8825;
const TAKEN = 0x9003;
const WIDTH = 0xa002;
const HEIGHT = 0xa003;
const LATITUDE = 2;
const LONGITUDE = 4;

interface IEntry {
    type: number;
    /** Where the value is in the file, and its bytes */
    offset: number;
    length: number;
}

/** Exif data, which is a small TIFF inside of a photo. TIFF, DNG and most of the raw formats are one too */
export async function readTiff(reader: BlobReader, base: number): Promise<Found> {
    const little = (await reader.text(base, 2)) === 'II';
    const short = async (offset: number) => (await reader.view(offset, 2)).getUint16(0, little);
    const long = async (offset: number) => (await reader.view(offset, 4)).getUint32(0, little);

    const table = async (start: number) => {
        const count = await short(start);
        const entries = new Map<number, IEntry>();

        for (let index = 0; index < count; index++) {
            const offset = start + 2 + index * 12;
            const type = await short(offset + 2);
            const length = (SIZES[type] ?? 0) * (await long(offset + 4));

            entries.set(await short(offset), {
                type,
                length,
                offset: length > 4 ? base + (await long(offset + 8)) : offset + 8,
            });
        }

        return entries;
    };
    const text = async (entry?: IEntry) =>
        entry && entry.length < 1024
            ? new TextDecoder().decode(await reader.read(entry.offset, entry.length)).split('\0')[0].trim()
            : '';
    const integer = async (entry?: IEntry) =>
        entry && (entry.type === 3 ? await short(entry.offset) : await long(entry.offset));
    const pointer = async (entry?: IEntry) => entry && base + (await long(entry.offset));

    const main = await table(base + (await long(base + 4)));
    const metadata: FileMetadata = {};
    const found: Found = { metadata, location: [] };

    metadata.camera = toCamera(await text(main.get(MAKE)), await text(main.get(MODEL)));

    const gps = await pointer(main.get(GPS));

    if (gps !== undefined) {
        const entries = await table(gps);
        const coordinates = [entries.get(LATITUDE), entries.get(LONGITUDE)].filter((entry) => !!entry);
        const values = await Promise.all(coordinates.map(({ offset, length }) => reader.read(offset, length)));

        // Android leaves them, but with zeros, when it hides them from the browser
        if (values.some((bytes) => bytes.some((byte) => byte))) {
            found.location.push(
                zeros(gps, 2 + entries.size * 12),
                ...[...entries.values()]
                    .filter(({ length }) => length > 4)
                    .map(({ offset, length }) => zeros(offset, length)),
            );
        }
    }

    const xmp = main.get(XMP);

    if (xmp) {
        found.location.push(...(await readXmp(reader, xmp.offset, xmp.length)).location);
    }

    const exif = await pointer(main.get(EXIF));
    const details = exif === undefined ? new Map<number, IEntry>() : await table(exif);

    metadata.takenAt = toLocalDate((await text(details.get(TAKEN))) || (await text(main.get(DATE))));
    metadata.width = await integer(details.get(WIDTH));
    metadata.height = await integer(details.get(HEIGHT));

    return found;
}
