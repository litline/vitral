import { readFileSync } from 'node:fs';

import { kindOf } from './functions/kind-of.function';
import { applyPatches, fromText, toText } from './functions/patches.function';
import { clean, toLocalDate } from './functions/values.function';
import { readFile } from './read-file.function';

const load = (name: string) => new Uint8Array(readFileSync(new URL(`../../mocks/files/${name}`, import.meta.url)));
const toFile = (data: Uint8Array<ArrayBuffer>, name: string) => new File([data], name);
const has = (data: Uint8Array, text: string) => Buffer.from(data).includes(Buffer.from(text, 'latin1'));

const size = { width: 64, height: 48 };
const photo = { ...size, camera: 'Canon EOS R6', takenAt: '2026-08-03T18:20:01' };

// Made with other programs: Pillow, ExifTool and FFmpeg
describe('Metadata', () => {
    it.each([
        ['photo.jpg', photo],
        ['photo.png', photo],
        ['photo.webp', photo],
        ['photo.heic', photo],
        ['photo.tif', photo],
        ['motion.jpg', photo],
        ['video.mp4', { ...size, duration: 0.4, takenAt: '2026-08-03T16:20:01Z' }],
        ['video.mov', { ...size, duration: 0.4 }],
        ['keys.mov', { ...size, duration: 0.4 }],
    ])('should read %s and take out only where it was made', async (name, metadata) => {
        const data = load(name);
        const before = data.slice();
        const found = await readFile(toFile(data, name));
        expect(found.metadata).toStrictEqual(metadata);
        expect(found.location.length).toBeGreaterThan(0);

        // As they go to the server and come back
        applyPatches(data, 0, found.location.map(toText).map(fromText));
        const after = await readFile(toFile(data, name));
        expect(after).toStrictEqual({ metadata, location: [] });
        ['GPSLatitude', '\xa9xyz', 'loci', '+41.9'].forEach((text) => expect(has(data, text)).toBe(false));

        const changed = data.filter((byte, index) => byte !== before[index]).length;
        expect(changed).toBeLessThan(400);
    });

    it.each([
        ['video.mkv', { ...size, duration: 0.4, title: 'Peli' }],
        ['song.mp3', { artist: 'Björk', album: 'Post', title: 'Hyperballad', duration: expect.any(Number) }],
        ['document.pdf', { title: 'Contrato', author: 'Ada', pages: 3 }],
    ])('should read %s', async (name, metadata) => {
        await expect(readFile(toFile(load(name), name))).resolves.toStrictEqual({ metadata, location: [] });
    });

    it('should not take for a location the zeros that Android leaves', async () => {
        const data = load('photo.jpg');
        const { location } = await readFile(toFile(data, 'a.jpg'));
        // Its values, but not the table that points to them
        applyPatches(data, 0, location.slice(1));

        await expect(readFile(toFile(data, 'a.jpg'))).resolves.toMatchObject({ location: [] });
    });

    it.each(['photo.jpg', 'photo.png', 'photo.webp', 'photo.heic', 'photo.tif', 'video.mp4', 'video.mkv', 'song.mp3'])(
        'should not fail with a broken %s',
        async (name) => {
            const data = load(name);

            for (const length of [3, 40, 200, Math.floor(data.length / 2)]) {
                const found = await readFile(toFile(data.slice(0, length), name));
                expect(Object.keys(found)).toStrictEqual(['metadata', 'location']);
            }

            // Sizes and positions that make no sense
            await expect(readFile(toFile(data.map((byte, index) => (index < 12 ? byte : 255)), name))).resolves.toBeDefined();
        },
    );

    it('should say nothing of the rest', async () => {
        const nothing = { metadata: {}, location: [] };
        await expect(readFile(new File([], 'empty.jpg'))).resolves.toStrictEqual(nothing);
        await expect(readFile(new File(['hello'], 'a.txt'))).resolves.toStrictEqual(nothing);
    });

    it('should patch only the bytes of its part', () => {
        const patches = [{ offset: 8, bytes: new Uint8Array([1, 2, 3, 4]) }];
        const part = (start: number) => {
            const data = new Uint8Array(5);
            applyPatches(data, start, patches);
            return [...data];
        };

        expect(part(0)).toStrictEqual([0, 0, 0, 0, 0]);
        expect(part(5)).toStrictEqual([0, 0, 0, 1, 2]);
        expect(part(10)).toStrictEqual([3, 4, 0, 0, 0]);
    });

    it.each([
        ['a.HEIC', '', 'photo'],
        ['a', 'image/png', 'photo'],
        ['logo.svg', 'image/svg+xml', undefined],
        ['a.mkv', '', 'video'],
        ['a.mp3', 'audio/mpeg', 'music'],
        ['a.docx', '', 'document'],
        ['a.zip', 'application/zip', undefined],
    ])('should know that %s (%s) is %s', (name, type, kind) => {
        expect(kindOf({ name, type })).toBe(kind);
    });

    it('should forget what makes no sense', () => {
        expect(toLocalDate('0000:00:00 00:00:00')).toBeUndefined();
        expect(toLocalDate('1980:01:01 00:00:00')).toBeUndefined();
        expect(clean({ title: ' a\0b ', camera: '\0', width: 0, duration: NaN, pages: 2 })).toStrictEqual({
            title: 'a b',
            pages: 2,
        });
        expect(clean({ title: 'a'.repeat(999) }).title).toHaveLength(300);
    });
});
