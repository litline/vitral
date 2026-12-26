import { PrivateStoreAnswer, PrivateStoreRequest } from './private-store.messages';

/** Only workers have it, and the types of the page do not know it */
interface ISyncHandle {
    write(data: Uint8Array, options: { at: number }): number;
    truncate(size: number): void;
    getSize(): number;
    flush(): void;
    close(): void;
}

let handle: ISyncHandle | undefined;

const full = () => new DOMException('There is no space', 'QuotaExceededError');

async function run(request: PrivateStoreRequest) {
    if (request.action === 'open') {
        // It is asked for again when there was no space
        handle?.close();
        handle = undefined;

        const root = await navigator.storage.getDirectory();
        const folder = await root.getDirectoryHandle(request.folder, { create: true });
        const file = await folder.getFileHandle(request.name, { create: !request.again });

        handle = await (file as unknown as { createSyncAccessHandle(): Promise<ISyncHandle> }).createSyncAccessHandle();
        // The whole size from the start: if it does not fit, it is better to know it now
        handle.truncate(request.size);

        if (handle.getSize() !== request.size) {
            throw full();
        }
    } else if (request.action === 'write') {
        // Firefox does not fail when there is no space: it writes less
        if (handle!.write(request.data, { at: request.offset }) !== request.data.length) {
            throw full();
        }

        handle!.flush();
    } else {
        handle?.close();
        handle = undefined;
    }
}

/** One at a time and in order */
let last = Promise.resolve();

addEventListener('message', ({ data: { id, ...request } }: MessageEvent<PrivateStoreRequest & { id: number }>) => {
    last = last.then(async () => {
        const answer: PrivateStoreAnswer = { id };

        try {
            await run(request as PrivateStoreRequest);
        } catch (error) {
            const { name, message } = error as Error;
            answer.error = { name, message };
        }

        postMessage(answer);
    });
});
