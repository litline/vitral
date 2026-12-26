/** Bytes that take the place of others in a file, which keeps its size */
export interface Patch {
    offset: number;
    bytes: Uint8Array<ArrayBuffer>;
}
