import { BlobReader } from '../blob-reader.class';
import { spaces } from '../functions/patches.function';
import { Patch } from '../patch.type';

const LONGEST = 4 * 1024 * 1024;
/** `exif:GPSLatitude="…"`, and the same as an element. Drones write their own `drone-dji:GpsLatitude` */
const WRITTEN = /\b(?!xmlns:)[\w.-]+:(?:GPS|Gps)\w*\s*=\s*(?:"[^"]*"|'[^']*')|<([\w.-]+:(?:GPS|Gps)\w*)[^>]*>[\s\S]*?<\/\1>/g;

/** Text that photo editors, drones and phones add to a file */
export async function readXmp(reader: BlobReader, offset: number, length: number) {
    if (length > LONGEST) {
        return { location: [] as Patch[], motion: false };
    }

    const text = await reader.text(offset, length);
    const written = [...text.matchAll(WRITTEN)];

    return {
        location: written.some(([one]) => /L(at|ong)itude/.test(one))
            ? written.map(({ 0: one, index }) => spaces(offset + index, one.length))
            : [],
        /** A phone keeps a short video behind the photo */
        motion: /MotionPhoto|MicroVideo/.test(text),
    };
}
