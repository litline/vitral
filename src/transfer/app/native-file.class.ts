import { IPicked } from './native.types';

/** Reads some bytes of a file of this device */
export type ReadBytes = (file: string, offset: number, length: number) => Promise<ArrayBuffer>;

const CHUNK = 1024 * 1024;

/** Makes a `Blob` that has nothing read from the device: what is asked for is read then */
function fill(blob: Blob, read: ReadBytes, id: string, from: number, size: number) {
    const bytes = (start = 0, length = size) => (length > 0 ? read(id, from + start, length) : new ArrayBuffer(0));

    return Object.defineProperties(blob, {
        size: { value: size },
        arrayBuffer: { value: async () => bytes() },
        bytes: { value: async () => new Uint8Array(await bytes()) },
        text: { value: async () => new TextDecoder().decode(await bytes()) },
        slice: {
            value: (start = 0, end = size, type = '') => {
                const at = (position: number) => (position < 0 ? Math.max(0, size + position) : Math.min(size, position));
                const first = at(start);

                return fill(new Blob([], { type }), read, id, from + first, Math.max(0, at(end) - first));
            },
        },
        stream: {
            value: () => {
                let offset = 0;

                return new ReadableStream<Uint8Array>({
                    async pull(controller) {
                        const chunk = new Uint8Array(await bytes(offset, Math.min(CHUNK, size - offset)));

                        offset += chunk.length;

                        if (chunk.length) {
                            controller.enqueue(chunk);
                        } else {
                            controller.close();
                        }
                    },
                });
            },
        },
    });
}

/** A file that the app has chosen. It works as the ones of the browser, and its parts leave without being read here */
export class NativeFile extends File {
    public readonly id: string;

    constructor({ id, name, size, modified, type }: IPicked, read: ReadBytes) {
        super([], name, { type, lastModified: modified });
        this.id = id;
        fill(this, read, id, 0, size);
    }
}
