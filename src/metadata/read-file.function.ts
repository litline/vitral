import { BlobReader } from './blob-reader.class';
import { Found } from './found.type';
import { kindOf } from './functions/kind-of.function';
import { clean } from './functions/values.function';
import { readAudio } from './formats/audio.function';
import { readHeif } from './formats/heif.function';
import { readJpeg } from './formats/jpeg.function';
import { readMatroska } from './formats/matroska.function';
import { readMp4 } from './formats/mp4.function';
import { readPdf } from './formats/pdf.function';
import { readPng } from './formats/png.function';
import { readTiff } from './formats/tiff.function';
import { readWebp } from './formats/webp.function';

const only = async (metadata: Promise<Found['metadata']>): Promise<Found> => ({ metadata: await metadata, location: [] });
/** Some files make a library read them whole */
const PATIENCE = 10_000;

/**
 * What a file says about itself, looking at its first bytes and not at its extension. It never fails: a broken file is
 * also uploaded
 */
export async function readFile(file: File): Promise<Found> {
    let timer: ReturnType<typeof setTimeout> | undefined;

    try {
        const found = await Promise.race([
            read(file),
            new Promise<undefined>((resolve) => (timer = setTimeout(() => resolve(undefined), PATIENCE))),
        ]);

        return { metadata: clean(found?.metadata ?? {}), location: found?.location ?? [] };
    } catch {
        return { metadata: {}, location: [] };
    } finally {
        clearTimeout(timer);
    }
}

async function read(file: File): Promise<Found | undefined> {
    const reader = new BlobReader(file);
    const start = await reader.text(0, Math.min(16, file.size));

    if (start.startsWith('\xff\xd8\xff')) {
        return readJpeg(reader);
    }

    if (start.startsWith('\x89PNG')) {
        return readPng(reader);
    }

    if (start.startsWith('RIFF') && start.slice(8, 12) === 'WEBP') {
        return readWebp(reader);
    }

    if (start.startsWith('II*\0') || start.startsWith('MM\0*')) {
        return readTiff(reader, 0);
    }

    if (start.startsWith('\x1aE\xdf\xa3')) {
        return only(readMatroska(reader));
    }

    if (start.startsWith('%PDF-')) {
        return only(readPdf(file));
    }

    const isBoxes = start.slice(4, 8) === 'ftyp';

    if (isBoxes && /^(hei|hev|mif1|msf1|avi)/.test(start.slice(8, 12))) {
        return readHeif(reader);
    }

    // M4A is made of boxes too, but what it has to say is in the format of the songs
    if (kindOf(file) === 'music') {
        return only(readAudio(file));
    }

    return isBoxes || start.slice(4, 8) === 'moov' ? readMp4(reader) : undefined;
}
