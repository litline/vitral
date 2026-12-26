import { FileMetadata } from '../../package';

import { BlobReader } from '../blob-reader.class';

const SEGMENT = 0x18538067;
const INFO = 0x1549a966;
const TRACKS = 0x1654ae6b;
const CLUSTER = 0x1f43b675;
const SCALE = 0x2ad7b1;
const DURATION = 0x4489;
const TITLE = 0x7ba9;
const TRACK = 0xae;
const VIDEO = 0xe0;
const WIDTH = 0xb0;
const HEIGHT = 0xba;

interface IElement {
    id: number;
    start: number;
    end: number;
}

/**
 * MKV and WebM. What it says is before the images, so only the beginning is read. Its date is not here: it is the one of
 * the file, not of the recording
 */
export async function readMatroska(reader: BlobReader): Promise<FileMetadata> {
    const metadata: FileMetadata = {};
    const segment = (await elementsOf(reader, 0, reader.size)).find(({ id }) => id === SEGMENT);

    for (const { id, start, end } of segment ? await elementsOf(reader, segment.start, segment.end) : []) {
        if (id === INFO) {
            const info = new Map((await elementsOf(reader, start, end)).map((element) => [element.id, element]));
            const scale = (await integer(reader, info.get(SCALE))) ?? 1_000_000;
            const duration = await decimal(reader, info.get(DURATION));
            const title = info.get(TITLE);

            metadata.duration = duration && (duration * scale) / 1e9;
            metadata.title =
                title && new TextDecoder().decode(await reader.read(title.start, Math.min(title.end - title.start, 1024)));
        } else if (id === TRACKS) {
            for (const track of (await elementsOf(reader, start, end)).filter((one) => one.id === TRACK)) {
                const video = (await elementsOf(reader, track.start, track.end)).find((one) => one.id === VIDEO);
                const size = video ? await elementsOf(reader, video.start, video.end) : [];
                const width = await integer(reader, size.find((one) => one.id === WIDTH));

                metadata.width ??= width;
                metadata.height ??= width && (await integer(reader, size.find((one) => one.id === HEIGHT)));
            }
        }
    }

    return metadata;
}

async function elementsOf(reader: BlobReader, from: number, to: number): Promise<IElement[]> {
    const elements: IElement[] = [];
    let offset = from;

    while (offset < to && elements.length < 1000) {
        const first = (await reader.view(offset, 1)).getUint8(0);
        const idLength = Math.clz32(first) - 23;

        if (idLength > 4) {
            break;
        }

        const id = await number(reader, offset, idLength);

        if (id === CLUSTER) {
            break;
        }

        offset += idLength;
        const mark = (await reader.view(offset, 1)).getUint8(0);
        const length = Math.clz32(mark) - 23;

        if (length > 8) {
            break;
        }

        // The first bit that is not zero says how long it is, and it is not part of the size
        const size =
            (mark - 2 ** (8 - length)) * 256 ** (length - 1) + (await number(reader, offset + 1, length - 1));
        const start = offset + length;
        // With every bit, nobody knew it when it was written
        const unknown = size === 2 ** (7 * length) - 1;
        const end = unknown ? to : start + size;

        if (end > to) {
            break;
        }

        elements.push({ id, start, end });
        offset = end;
    }

    return elements;
}

async function number(reader: BlobReader, offset: number, length: number) {
    return (await reader.read(offset, length)).reduce((value, byte) => value * 256 + byte, 0);
}

const integer = async (reader: BlobReader, element?: IElement) =>
    element && element.end - element.start <= 8 ? number(reader, element.start, element.end - element.start) : undefined;

async function decimal(reader: BlobReader, element?: IElement) {
    if (!element) {
        return undefined;
    }

    const length = element.end - element.start;
    const view = await reader.view(element.start, length);

    return length === 8 ? view.getFloat64(0) : view.getFloat32(0);
}
