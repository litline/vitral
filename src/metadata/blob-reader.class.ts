const WINDOW = 64 * 1024;

/** Reads small pieces of a file of any size. What is close to the last piece does not go to the disk again */
export class BlobReader {
    public readonly size: number;

    private start = 0;
    private bytes = new Uint8Array(0);

    constructor(private readonly blob: Blob) {
        this.size = blob.size;
    }

    /** Never less than what is asked for: a file that ends before is broken */
    public async read(offset: number, length: number): Promise<Uint8Array<ArrayBuffer>> {
        if (offset < 0 || length < 0 || offset + length > this.size) {
            throw new RangeError('It is out of the file');
        }

        if (offset < this.start || offset + length > this.start + this.bytes.length) {
            const end = Math.min(this.size, offset + Math.max(length, WINDOW));

            this.bytes = new Uint8Array(await this.blob.slice(offset, end).arrayBuffer());
            this.start = offset;
        }

        return this.bytes.subarray(offset - this.start, offset - this.start + length);
    }

    public async view(offset: number, length: number): Promise<DataView> {
        const bytes = await this.read(offset, length);

        return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    }

    /** One character for each byte */
    public async text(offset: number, length: number): Promise<string> {
        return latin(await this.read(offset, length));
    }
}

/** `TextDecoder` changes some of the bytes, and here the position of each one matters */
export function latin(bytes: Uint8Array): string {
    let text = '';

    for (let index = 0; index < bytes.length; index += 8192) {
        text += String.fromCharCode(...bytes.subarray(index, index + 8192));
    }

    return text;
}
