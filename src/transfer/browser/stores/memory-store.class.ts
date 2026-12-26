import { IDownloadStore } from './download-store.interface';
import { giveFile } from './give-file.function';

/** For small files */
export class MemoryStore implements IDownloadStore {
    private readonly parts: Uint8Array<ArrayBuffer>[] = [];

    constructor(
        private readonly name: string,
        private readonly type: string,
    ) {}

    public async write(part: number, _offset: number, data: Uint8Array<ArrayBuffer>) {
        this.parts[part] = data;
    }

    public async finish() {
        giveFile(new Blob(this.parts, { type: this.type }), this.name);
        await this.discard();
    }

    public async discard() {
        this.parts.length = 0;
    }
}
