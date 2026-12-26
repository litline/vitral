import { BlobReader } from '../blob-reader.class';

export interface IBox {
    type: string;
    /** Of what it has inside */
    start: number;
    end: number;
    /** Where the four letters of its type are */
    name: number;
}

const MOST = 10_000;

/** MP4, MOV, HEIC and AVIF are made of boxes, some inside of others */
export async function boxesOf(reader: BlobReader, start: number, end: number): Promise<IBox[]> {
    const boxes: IBox[] = [];
    let offset = start;

    while (offset + 8 <= end && boxes.length < MOST) {
        const view = await reader.view(offset, 8);
        const type = await reader.text(offset + 4, 4);
        let size = view.getUint32(0);
        let header = 8;

        if (size === 1) {
            size = Number((await reader.view(offset + 8, 8)).getBigUint64(0));
            header = 16;
        } else if (size === 0) {
            size = end - offset;
        }

        // The rest is not a box, or the file is not whole
        if (size < header || offset + size > end) {
            break;
        }

        boxes.push({ type, start: offset + header, end: offset + size, name: offset + 4 });
        offset += size;
    }

    return boxes;
}

/** `meta` has 4 bytes before its boxes in some formats, but not in the ones of QuickTime */
export async function metaBoxes(reader: BlobReader, { start, end }: IBox): Promise<IBox[]> {
    const plain = end - start >= 8 && (await reader.text(start + 4, 4)) === 'hdlr';

    return boxesOf(reader, plain ? start : start + 4, end);
}
