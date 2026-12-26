import { FilePatch } from '../../package';

import { Patch } from '../patch.type';

export const zeros = (offset: number, length: number): Patch => ({ offset, bytes: new Uint8Array(length) });

/** For text: a zero would break it */
export const spaces = (offset: number, length: number): Patch => ({ offset, bytes: new Uint8Array(length).fill(0x20) });

/** Writes over `data`, the bytes of the file that start at `start`, whatever patches fall in them */
export function applyPatches(data: Uint8Array, start: number, patches: Patch[]) {
    for (const { offset, bytes } of patches) {
        const from = Math.max(offset, start);
        const to = Math.min(offset + bytes.length, start + data.length);

        if (from < to) {
            data.set(bytes.subarray(from - offset, to - offset), from - start);
        }
    }
}

export const toText = ({ offset, bytes }: Patch): FilePatch => ({
    offset,
    data: btoa(String.fromCharCode(...bytes)),
});

export const fromText = ({ offset, data }: FilePatch): Patch => ({
    offset,
    bytes: Uint8Array.from(atob(data), (letter) => letter.charCodeAt(0)),
});
