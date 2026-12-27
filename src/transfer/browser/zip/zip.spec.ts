import { crc32 as nodeCrc32 } from 'node:zlib';

import { crc32, joinCrc32 } from './crc32.function';
import { ZipLayout } from './zip-layout.class';
import { zipPaths } from './zip-paths.function';

const GB = 1024 ** 3;

describe('crc32', () => {
    const data = Uint8Array.from({ length: 1003 }, (_, index) => (index * 31 + (index >> 3)) & 255);

    it('should be the one of ZIP, with any length', () => {
        for (const length of [0, 1, 7, 8, 9, 1003]) {
            expect(crc32(data.subarray(0, length))).toBe(nodeCrc32(data.subarray(0, length)));
        }
    });

    it.each([0, 1, 8, 500, 1002, 1003])('should join two pieces, the first one of %i bytes', (cut) => {
        const [first, second] = [data.subarray(0, cut), data.subarray(cut)];

        expect(joinCrc32(crc32(first), crc32(second), second.length)).toBe(nodeCrc32(data));
    });
});

describe('zipPaths', () => {
    const paths = (...files: string[]) =>
        zipPaths(files.map((file) => ({ path: file.split('/').slice(0, -1), name: file.split('/').at(-1)! })));

    it('should give another name to the ones that are repeated in the same place', () => {
        expect(paths('a.mp3', 'a.mp3', 'Live/a.mp3', 'A.MP3', 'a (2).mp3', 'readme', 'readme', '.env', '.env')).toEqual(
            [
                'a.mp3',
                'a (2).mp3',
                'Live/a.mp3',
                'A (3).MP3',
                'a (2) (2).mp3',
                'readme',
                'readme (2)',
                '.env',
                '.env (2)',
            ],
        );
    });

    it('should not call a file as the folder next to it', () => {
        expect(paths('Live', 'Live/a.mp3')).toEqual(['Live (2)', 'Live/a.mp3']);
    });

    it('should never leave the folder where it is opened, and be valid in Windows', () => {
        expect(
            zipPaths([
                { path: ['..', 'C:'], name: '../../etc/passwd' },
                { path: [], name: 'what?.txt' },
                { path: [], name: 'con.txt' },
                { path: [], name: 'end. ' },
                { path: [], name: 'n\u0303.txt' },
            ]),
        ).toEqual(['_/C_/.._.._etc_passwd', 'what_.txt', '_con.txt', 'end', 'ñ.txt']);
    });

    it('should not take long with thousands of the same name', () => {
        const names = zipPaths(Array.from({ length: 10_000 }, () => ({ path: ['x'], name: 'a.jpg' })));

        expect(new Set(names).size).toBe(10_000);
        expect(names.at(-1)).toBe('x/a (10000).jpg');
    });
});

describe('ZipLayout', () => {
    const file = (name: string, size: number) => ({ path: [], name, size });

    it('should leave no hole and step on nothing', () => {
        const layout = new ZipLayout([file('e', 0), file('a', 25), file('b', 0), file('c', 10), file('d', 0)], 10);
        const gaps = Array.from({ length: layout.lastGap + 1 }, (_, index) => layout.gap(index, () => 0));
        const all = [
            ...layout.parts.map(({ piece, offset, length }) => ({ piece, offset, length })),
            ...gaps.map(({ piece, offset, data }) => ({ piece, offset, length: data.length })),
        ].sort((a, b) => a.piece - b.piece);

        expect(all.map(({ piece }) => piece)).toEqual(Array.from({ length: layout.pieces }, (_, index) => index));
        expect(all.reduce((end, { offset, length }) => (expect(offset).toBe(end), end + length), 0)).toBe(layout.size);
        expect(layout.parts.reduce((sum, { weight }) => sum + weight, 0)).toBe(layout.size);
    });

    it('should use the fields of ZIP64 only when they are needed', () => {
        const extra = (sizes: number[]) => {
            const layout = new ZipLayout(
                sizes.map((size, index) => file(`${index}`, size)),
                GB,
            );
            const { data } = layout.gap(layout.lastGap, () => 0);

            return Buffer.from(data).includes(Buffer.from([0x50, 0x4b, 6, 6]));
        };

        expect(extra([GB, GB])).toBe(false);
        expect(extra([3 * GB, 2 * GB])).toBe(true);
        expect(extra([5 * GB])).toBe(true);
    });
});
