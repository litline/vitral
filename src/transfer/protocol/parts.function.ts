/** Bytes of a part. It is what is tried again, and what a transfer goes on from */
export const PART_SIZE = 16 * 1024 * 1024;

/** Most bytes of a message: every browser takes this much */
export const FRAME_SIZE = 64 * 1024;

export const partCount = (size: number, partSize: number) => Math.ceil(size / partSize);

/** Bytes of a part, by its number from 0. The last one is what is left */
export const partLength = (size: number, partSize: number, number: number) =>
    Math.max(0, Math.min(partSize, size - number * partSize));
