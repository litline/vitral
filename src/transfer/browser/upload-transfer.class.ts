import { Upload, UploadCreate, VitralFile } from '../../package';

import { partLength } from '../protocol/parts.function';

import { IConnection, IPartRequest } from './connection.interface';
import { PartQueue } from './part-queue.class';
import { patient } from './patient.function';
import { Transfer } from './transfer.class';

export interface IUploadApi {
    create(file: UploadCreate): Promise<Upload>;
    complete(id: string): Promise<VitralFile>;
    cancel(id: string): Promise<void>;
}

export class UploadTransfer extends Transfer {
    public readonly kind = 'upload';
    public readonly name: string;
    public readonly size: number;

    private upload?: string;

    constructor(
        private readonly file: File,
        private readonly api: IUploadApi,
        queue: PartQueue,
        onChange: (status: boolean) => void,
        private readonly onDone: (file: VitralFile) => void = () => {},
    ) {
        super(queue, onChange);
        this.name = file.name;
        this.size = file.size;
    }

    /** The id of the API, once it is known */
    public get uploadId() {
        return this.upload;
    }

    public renew() {
        return this.prepare();
    }

    /** The API recognises the file by its name, size and date, and says which parts it already has */
    protected async prepare() {
        const { name, size, type, lastModified } = this.file;
        const upload = await patient(
            () => this.api.create({ name, size, type, modifiedAt: new Date(lastModified).toISOString() }),
            this.signal,
        );

        this.upload = upload.id;
        this.token = upload.token;
        this.partSize = upload.partSize;
        upload.parts.forEach((part) => this.done.add(part));
    }

    protected async move(connection: IConnection, request: IPartRequest) {
        const start = request.part * this.partSize;
        const length = partLength(this.size, this.partSize, request.part);
        const data = new Uint8Array(await this.file.slice(start, start + length).arrayBuffer());

        await connection.put(request, data);
    }

    protected async finish() {
        this.onDone(await patient(() => this.api.complete(this.upload!), this.signal));
    }

    protected async discard() {
        if (this.upload) {
            await this.api.cancel(this.upload);
        }
    }
}
