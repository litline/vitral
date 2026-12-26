import { BlobReader } from '../blob-reader.class';
import { Found } from '../found.type';
import { spaces } from '../functions/patches.function';
import { fromSeconds1904 } from '../functions/values.function';
import { Patch } from '../patch.type';

import { boxesOf, IBox, metaBoxes } from './bmff.function';
import { readXmp } from './xmp.function';

const XMP_UUID = '\xbe\x7a\xcf\xcb\x97\xa9\x42\xe8\x9c\x71\x99\x94\x91\xe3\xaf\xac';

/** Videos of phones and cameras: MP4, MOV and 3GP. `start` is not 0 when it is behind a photo */
export async function readMp4(reader: BlobReader, start = 0): Promise<Found | undefined> {
    const main = await boxesOf(reader, start, reader.size);
    const movie = main.find(({ type }) => type === 'moov');

    if (!movie) {
        return undefined;
    }

    const inside = await boxesOf(reader, movie.start, movie.end);
    const metadata = await readTimes(reader, inside.find(({ type }) => type === 'mvhd'));

    for (const track of inside.filter(({ type }) => type === 'trak')) {
        Object.assign(metadata, await readSize(reader, track));
    }

    const location: Patch[] = [];

    for (const box of inside) {
        if (box.type === 'udta') {
            location.push(...(await readUserData(reader, box)));
        } else if (box.type === 'meta') {
            location.push(...(await readKeys(reader, box)));
        }
    }

    for (const { start: from, end } of main.filter(({ type }) => type === 'uuid')) {
        if ((await reader.text(from, 16)) === XMP_UUID) {
            location.push(...(await readXmp(reader, from + 16, end - from - 16)).location);
        }
    }

    return { metadata, location };
}

async function readTimes(reader: BlobReader, box?: IBox): Promise<Found['metadata']> {
    if (!box) {
        return {};
    }

    const view = await reader.view(box.start, 32);
    const wide = view.getUint8(0) === 1;
    const created = wide ? Number(view.getBigUint64(4)) : view.getUint32(4);
    const scale = view.getUint32(wide ? 20 : 12);
    const duration = wide ? Number(view.getBigUint64(24)) : view.getUint32(16);

    return { takenAt: fromSeconds1904(created), duration: scale ? duration / scale : undefined };
}

async function readSize(reader: BlobReader, track: IBox): Promise<Found['metadata']> {
    const box = (await boxesOf(reader, track.start, track.end)).find(({ type }) => type === 'tkhd');

    if (!box) {
        return {};
    }

    const view = await reader.view(box.end - 44, 44);
    const [width, height] = [view.getUint16(36), view.getUint16(40)];

    if (!width || !height) {
        return {};
    }

    // Recorded with the phone upright: the video lies down, and says that it has to be turned
    return view.getInt32(4) ? { width: height, height: width } : { width, height };
}

async function readUserData(reader: BlobReader, box: IBox): Promise<Patch[]> {
    const location: Patch[] = [];

    for (const { type, name, start, end } of await boxesOf(reader, box.start, box.end)) {
        if (type === '\xa9xyz' || type === 'loci') {
            const bytes = new Uint8Array(end - name);

            // A box of nothing, which any player skips
            bytes.set([0x66, 0x72, 0x65, 0x65]);
            location.push({ offset: name, bytes });
        } else if (type === 'XMP_') {
            location.push(...(await readXmp(reader, start, end - start)).location);
        } else if (type === 'meta') {
            location.push(...(await readKeys(reader, { type, name, start, end })));
        }
    }

    return location;
}

/** `com.apple.quicktime.location.ISO6709` and others: a list of names, and another one with the values */
async function readKeys(reader: BlobReader, meta: IBox): Promise<Patch[]> {
    const boxes = await metaBoxes(reader, meta);
    const keys = boxes.find(({ type }) => type === 'keys');
    const values = boxes.find(({ type }) => type === 'ilst');

    if (!keys || !values) {
        return [];
    }

    const names = (await boxesOf(reader, keys.start + 8, keys.end)).map(({ start, end }) =>
        reader.text(start, Math.min(end - start, 200)),
    );
    const location: Patch[] = [];

    for (const { name, start, end } of await boxesOf(reader, values.start, values.end)) {
        const index = (await reader.view(name, 4)).getUint32(0);

        // After the size, the letters, the type and the language of `data`
        const [value, length] = [start + 16, end - start - 16];
        const named = /\.location\./.test((await names[index - 1]) ?? '');

        if (named && length > 0 && (await reader.text(value, length)).trim()) {
            location.push(spaces(value, length));
        }
    }

    return location;
}
