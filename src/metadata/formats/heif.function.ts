import { BlobReader } from '../blob-reader.class';
import { Found } from '../found.type';
import { clean } from '../functions/values.function';

import { boxesOf, IBox, metaBoxes } from './bmff.function';
import { readTiff } from './tiff.function';
import { readXmp } from './xmp.function';

/** Photos of phones: HEIC and AVIF. The Exif data is an item more, as the image */
export async function readHeif(reader: BlobReader): Promise<Found> {
    const found: Found = { metadata: {}, location: [] };
    const meta = (await boxesOf(reader, 0, reader.size)).find(({ type }) => type === 'meta');

    if (!meta) {
        return found;
    }

    const boxes = await metaBoxes(reader, meta);
    const one = (name: string) => boxes.find(({ type }) => type === name);
    const items = await readItems(reader, one('iinf'));
    const places = await readPlaces(reader, one('iloc'), one('idat'));

    for (const [id, kind] of items) {
        const place = places.get(id);

        if (!place) {
            continue;
        }

        if (kind === 'Exif') {
            const skip = (await reader.view(place.offset, 4)).getUint32(0);
            const { metadata, location } = await readTiff(reader, place.offset + 4 + skip);

            Object.assign(found.metadata, metadata);
            found.location.push(...location);
        } else {
            found.location.push(...(await readXmp(reader, place.offset, place.length)).location);
        }
    }

    // The one of the image can have a border that is not seen
    found.metadata = { ...(await readSize(reader, one('iprp'))), ...clean(found.metadata) };

    return found;
}

/** Only the ones that say something: their number, and `Exif` or `xmp` */
async function readItems(reader: BlobReader, box?: IBox) {
    const items = new Map<number, 'Exif' | 'xmp'>();

    if (!box) {
        return items;
    }

    const short = (await reader.view(box.start, 1)).getUint8(0) === 0;

    for (const { start, end } of await boxesOf(reader, box.start + (short ? 6 : 8), box.end)) {
        const wide = (await reader.view(start, 1)).getUint8(0) === 3;
        const type = start + (wide ? 10 : 8);
        const view = await reader.view(start + 4, 4);
        const id = wide ? view.getUint32(0) : view.getUint16(0);
        const text = await reader.text(type, Math.min(end - type, 200));

        if (text.startsWith('Exif')) {
            items.set(id, 'Exif');
        } else if (text.startsWith('mime') && text.includes('application/rdf+xml')) {
            items.set(id, 'xmp');
        }
    }

    return items;
}

async function readPlaces(reader: BlobReader, box?: IBox, data?: IBox) {
    const places = new Map<number, { offset: number; length: number }>();

    if (!box) {
        return places;
    }

    let offset = box.start;
    const next = async (bytes: number) => {
        let value = 0;

        for (const byte of await reader.read(offset, bytes)) {
            value = value * 256 + byte;
        }

        offset += bytes;

        return value;
    };

    const version = await next(1);
    await next(3);
    const sizes = await next(1);
    const others = await next(1);
    const count = await next(version < 2 ? 2 : 4);

    for (let index = 0; index < count; index++) {
        const id = await next(version < 2 ? 2 : 4);
        const inside = version > 0 && ((await next(2)) & 15) === 1;
        await next(2);
        const base = await next(others >> 4);
        const extents = await next(2);

        for (let extent = 0; extent < extents; extent++) {
            await next(version > 0 ? others & 15 : 0);
            const start = base + (await next(sizes >> 4)) + (inside && data ? data.start : 0);
            const length = await next(sizes & 15);

            // In several pieces only the image makes sense
            if (extents === 1) {
                places.set(id, { offset: start, length });
            }
        }
    }

    return places;
}

/** Of the biggest image: the others are its pieces and its thumbnail */
async function readSize(reader: BlobReader, box?: IBox) {
    const properties = box && (await boxesOf(reader, box.start, box.end)).find(({ type }) => type === 'ipco');
    let best = { width: 0, height: 0 };

    for (const { type, start } of properties ? await boxesOf(reader, properties.start, properties.end) : []) {
        if (type === 'ispe') {
            const view = await reader.view(start, 12);
            const [width, height] = [view.getUint32(4), view.getUint32(8)];

            best = width * height > best.width * best.height ? { width, height } : best;
        }
    }

    return best.width ? best : {};
}
