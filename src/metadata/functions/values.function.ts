import { FileMetadata } from '../../package';

/** Seconds from 1904, which is how videos count, to 1970 */
const EPOCH_1904 = 2_082_844_800;
/** Before there is no digital photo: it is a clock nobody set */
const FIRST_YEAR = 1990;
const LONGEST = 300;

/** `2026:08:03 18:20:01` to `2026-08-03T18:20:01`: the hour of the place where it was taken */
export function toLocalDate(text: string): string | undefined {
    const [, date, time] = /^(\d{4}[:-]\d\d[:-]\d\d)[ T](\d\d:\d\d:\d\d)/.exec(text) ?? [];

    return date && toDate(`${date.replaceAll(':', '-')}T${time}`);
}

/** Seconds from 1904, in UTC */
export function fromSeconds1904(seconds: number): string | undefined {
    return toDate(new Date((seconds - EPOCH_1904) * 1000));
}

export function toDate(date: Date | string): string | undefined {
    const time = new Date(date);

    if (Number.isNaN(time.getTime()) || time.getFullYear() < FIRST_YEAR) {
        return undefined;
    }

    return typeof date === 'string' ? date : `${time.toISOString().slice(0, 19)}Z`;
}

/** `Canon` and `Canon EOS R6` are only `Canon EOS R6` */
export function toCamera(make: string, model: string): string | undefined {
    const camera = model.toLowerCase().startsWith(make.toLowerCase()) ? model : `${make} ${model}`;

    return camera.trim() || undefined;
}

/** Only what has a value, and nothing that a broken file could make huge */
export function clean(metadata: FileMetadata): FileMetadata {
    const entries = Object.entries(metadata).flatMap(([key, value]): [string, unknown][] => {
        if (typeof value === 'string') {
            const text = [...value.replace(/\p{Cc}+/gu, ' ').trim()].slice(0, LONGEST).join('');

            return text ? [[key, text]] : [];
        }

        const number = key === 'duration' ? Math.round((value ?? 0) * 10) / 10 : value;

        return number && Number.isFinite(number) && number > 0 && number < 1e9 ? [[key, number]] : [];
    });

    return Object.fromEntries(entries);
}
