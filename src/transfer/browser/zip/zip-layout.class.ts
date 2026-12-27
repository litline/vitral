import { partCount, partLength } from '../../protocol/parts.function';

import { IZipPlace, zipPaths } from './zip-paths.function';

export interface IZipFile extends IZipPlace {
    size: number;
}

/** A part of one of the files */
export interface IZipPart {
    /** Position of the file */
    file: number;
    /** From 0, in its file */
    part: number;
    length: number;
    /** Where it goes in the ZIP */
    offset: number;
    /** Everything that is written has a number, in order */
    piece: number;
    /** With what the ZIP adds next to it. All of them make the size of the ZIP */
    weight: number;
}

/** What the ZIP adds before a file, between two of them, or at the end */
interface IGap {
    offset: number;
    piece: number;
    /** The file that ends here, if any */
    closes?: number;
    /** The ones that start here: many when they are empty */
    from: number;
    to: number;
}

interface IEntry {
    name: Uint8Array;
    size: number;
    offset: number;
    /** Its size does not fit in the fields of an old ZIP */
    big: boolean;
}

const LIMIT = 0xffffffff;
const UTF8 = 1 << 11;
/** The CRC comes behind the file: it is not known when it starts */
const CRC_BEHIND = 1 << 3;
const NORMAL = 20;
const ZIP64 = 45;
const UNIX = 3 << 8;
/** A normal file that its owner can change and everybody can read */
const MODE = 0o100644;

/** Little endian, one after another: `[bytes, value]` */
function pack(...fields: [2 | 4 | 8, number][]) {
    const bytes = new Uint8Array(fields.reduce((sum, [length]) => sum + length, 0));
    const view = new DataView(bytes.buffer);
    let offset = 0;

    fields.forEach(([length, value]) => {
        if (length === 2) {
            view.setUint16(offset, value, true);
        } else if (length === 4) {
            view.setUint32(offset, value, true);
        } else {
            view.setBigUint64(offset, BigInt(value), true);
        }

        offset += length;
    });

    return bytes;
}

function join(pieces: Uint8Array[]) {
    const bytes = new Uint8Array(pieces.reduce((sum, { length }) => sum + length, 0));
    let offset = 0;

    pieces.forEach((piece) => {
        bytes.set(piece, offset);
        offset += piece.length;
    });

    return bytes;
}

/**
 * A ZIP without compressing, so everything has its place before the first byte arrives: photos, music and videos are
 * already compressed. Only the CRC of each file is left for later
 */
export class ZipLayout {
    public readonly size: number;
    public readonly parts: IZipPart[] = [];
    /** Of each file that is not empty: its parts, and the gap that comes behind it */
    public readonly spans = new Map<number, { first: number; count: number; gap: number }>();
    /** Parts of the files, and what goes between them */
    public readonly pieces: number;

    private readonly entries: IEntry[];
    private readonly gaps: IGap[] = [];
    /** Date and time, as MS-DOS had them */
    private readonly date: number;
    private readonly time: number;

    constructor(files: IZipFile[], partSize: number, now = new Date()) {
        const encoder = new TextEncoder();

        this.date = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
        this.time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
        this.entries = zipPaths(files).map((path, index) => ({
            name: encoder.encode(path),
            size: files[index].size,
            offset: 0,
            big: files[index].size >= LIMIT,
        }));

        let offset = 0;
        let piece = 0;
        let gap: IGap = { offset, piece: piece++, from: 0, to: 0 };

        this.entries.forEach((entry, file) => {
            entry.offset = offset;
            offset += this.header(entry).length;
            gap.to = file + 1;

            if (!entry.size) {
                return;
            }

            this.gaps.push(gap);

            const count = partCount(entry.size, partSize);

            this.spans.set(file, { first: this.parts.length, count, gap: this.gaps.length });

            for (let part = 0; part < count; part++) {
                const length = partLength(entry.size, partSize, part);

                this.parts.push({ file, part, length, offset, piece: piece++, weight: length });
                offset += length;
            }

            gap = { offset, piece: piece++, closes: file, from: file + 1, to: file + 1 };
            offset += this.descriptor(entry, 0).length;
        });
        this.gaps.push(gap);
        this.pieces = piece;
        this.size = offset + this.directory(offset, () => 0).length;
        this.weigh();
    }

    public get lastGap() {
        return this.gaps.length - 1;
    }

    /** What goes in a gap, once the files before have their CRC. The last one needs the one of all of them */
    public gap(index: number, crcOf: (file: number) => number) {
        const { offset, piece, closes, from, to } = this.gaps[index];
        const bytes = [
            ...(closes === undefined ? [] : [this.descriptor(this.entries[closes], crcOf(closes))]),
            ...this.entries.slice(from, to).map((entry) => this.header(entry)),
        ];

        if (index === this.lastGap) {
            const start = offset + bytes.reduce((sum, { length }) => sum + length, 0);

            bytes.push(this.directory(start, crcOf));
        }

        return { offset, piece, data: join(bytes) };
    }

    private weigh() {
        const last = this.parts.at(-1);
        let end = 0;

        this.parts.forEach((part) => {
            part.weight += part.offset - end;
            end = part.offset + part.length;
        });

        if (last) {
            last.weight += this.size - end;
        }
    }

    private header({ name, size, big }: IEntry) {
        const old = big ? LIMIT : size;

        return join([
            pack(
                [4, 0x04034b50],
                [2, big ? ZIP64 : NORMAL],
                [2, UTF8 | (size ? CRC_BEHIND : 0)],
                [2, 0], // not compressed
                [2, this.time],
                [2, this.date],
                [4, 0],
                [4, old],
                [4, old],
                [2, name.length],
                [2, big ? 20 : 0],
            ),
            name,
            ...(big ? [pack([2, 1], [2, 16], [8, size], [8, size])] : []),
        ]);
    }

    private descriptor({ size, big }: IEntry, crc: number) {
        const length = big ? 8 : 4;

        return pack([4, 0x08074b50], [4, crc], [length, size], [length, size]);
    }

    /** The list of the files, which is what is read first when a ZIP is opened */
    private directory(start: number, crcOf: (file: number) => number) {
        const list = join(
            this.entries.map(({ name, size, offset, big }, file) => {
                const far = offset >= LIMIT;
                const extra: [8, number][] = [
                    ...(big
                        ? ([
                              [8, size],
                              [8, size],
                          ] as [8, number][])
                        : []),
                    ...(far ? ([[8, offset]] as [8, number][]) : []),
                ];
                const old = big ? LIMIT : size;

                return join([
                    pack(
                        [4, 0x02014b50],
                        [2, UNIX | ZIP64],
                        [2, extra.length ? ZIP64 : NORMAL],
                        [2, UTF8 | (size ? CRC_BEHIND : 0)],
                        [2, 0],
                        [2, this.time],
                        [2, this.date],
                        [4, size ? crcOf(file) : 0],
                        [4, old],
                        [4, old],
                        [2, name.length],
                        [2, extra.length ? 4 + extra.length * 8 : 0],
                        [2, 0], // comment
                        [2, 0], // disk
                        [2, 0],
                        [4, MODE * 0x10000],
                        [4, far ? LIMIT : offset],
                    ),
                    name,
                    ...(extra.length ? [pack([2, 1], [2, extra.length * 8], ...extra)] : []),
                ]);
            }),
        );
        const count = this.entries.length;
        const far = start >= LIMIT;

        return join([
            list,
            ...(far
                ? [
                      pack(
                          [4, 0x06064b50],
                          [8, 44],
                          [2, UNIX | ZIP64],
                          [2, ZIP64],
                          [4, 0],
                          [4, 0],
                          [8, count],
                          [8, count],
                          [8, list.length],
                          [8, start],
                      ),
                      pack([4, 0x07064b50], [4, 0], [8, start + list.length], [4, 1]),
                  ]
                : []),
            pack(
                [4, 0x06054b50],
                [2, 0],
                [2, 0],
                [2, count],
                [2, count],
                [4, list.length],
                [4, far ? LIMIT : start],
                [2, 0],
            ),
        ]);
    }
}
