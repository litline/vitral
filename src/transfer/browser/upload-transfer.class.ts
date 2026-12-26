import { FilePatch, Upload, UploadCreate, VitralFile } from '../../package';

import { Found } from '../../metadata/found.type';
import { applyPatches, toText } from '../../metadata/functions/patches.function';
import { Patch } from '../../metadata/patch.type';

import { partLength } from '../protocol/parts.function';

import { IConnection, IPartRequest } from './connection.interface';
import { PartQueue } from './part-queue.class';
import { patient } from './patient.function';
import { IPickedFile } from './picker/picked-file.interface';
import { Transfer } from './transfer.class';

export interface IUploadApi {
    create(file: UploadCreate): Promise<Upload>;
    complete(id: string): Promise<VitralFile>;
    cancel(id: string): Promise<void>;
}

/** What the user has decided about the file, before it is in Vitral */
export interface IUploadPlan {
    name?: string;
    description?: string;
    tagIds: number[];
}

export interface IUploadSource extends IPickedFile {
    plan?: IUploadPlan;
    /** Nothing: it has not been decided. It only matters when the file says where it was made */
    removeLocation?: boolean;
}

/** The most that the API takes of each one. It is only reached by broken files */
const MOST_PATCHES = 64;
const LONGEST_PATCH = 6000;

/** A long one goes in pieces */
function toPatches(location: Patch[]): FilePatch[] | undefined {
    const pieces = location.flatMap(({ offset, bytes }) =>
        Array.from({ length: Math.ceil(bytes.length / LONGEST_PATCH) }, (_, index) => {
            const start = index * LONGEST_PATCH;

            return toText({ offset: offset + start, bytes: bytes.slice(start, start + LONGEST_PATCH) });
        }),
    );

    return pieces.length && pieces.length <= MOST_PATCHES ? pieces : undefined;
}

export class UploadTransfer extends Transfer {
    public readonly kind = 'upload';
    public readonly name: string;
    public readonly size: number;
    public readonly type: string;
    public readonly path: string;
    public readonly file: File;

    /** It can change until the file arrives */
    public plan?: IUploadPlan;
    /** Only before starting */
    public removeLocation?: boolean;

    private upload?: string;
    private sentPlan?: IUploadPlan;
    private facts?: Found;
    private tried = false;
    private patches: Patch[] = [];

    constructor(
        source: IUploadSource,
        private readonly api: IUploadApi,
        queue: PartQueue,
        onChange: (status: boolean) => void,
        private readonly onDone: (file: VitralFile) => void = () => {},
    ) {
        super(queue, onChange);
        this.file = source.file;
        this.path = source.path;
        this.plan = source.plan;
        this.removeLocation = source.removeLocation;
        this.name = source.file.name;
        this.size = source.file.size;
        this.type = source.file.type;
    }

    /** The id of the API, once it is known */
    public get uploadId() {
        return this.upload;
    }

    /** What the file says about itself, once it has been read */
    public get found() {
        return this.facts;
    }

    /** It says where it was made, and nobody has decided what to do with it */
    public get undecided() {
        return !!this.facts?.location.length && this.removeLocation === undefined;
    }

    /** The API knows the file, but not what the user decided later */
    public get late() {
        return !!this.upload && this.plan !== this.sentPlan;
    }

    /** What was late has been sent in another way */
    public sent() {
        this.sentPlan = this.plan;
    }

    /** It was looked at, although it could not be read */
    public get looked() {
        return this.tried;
    }

    /** What knows how to read them is only loaded when there is something to upload */
    public async read() {
        try {
            return (this.facts ??= await (await import('../../metadata/read-file.function')).readFile(this.file));
        } finally {
            this.tried = true;
        }
    }

    public renew() {
        return this.prepare();
    }

    /** The API recognises the file by its folders, name, size and date, and says which parts it already has */
    protected async prepare() {
        const { name, size, type, lastModified } = this.file;
        const { metadata, location } = await this.read();

        this.patches = this.removeLocation ? location : [];

        const upload = await patient(async () => {
            const { plan } = this;
            const created = await this.api.create({
                name,
                size,
                type,
                modifiedAt: new Date(lastModified).toISOString(),
                path: this.path,
                metadata,
                location: this.removeLocation ? undefined : toPatches(location),
                // Only once: a tag of the plan may be deleted later
                prepared: plan === this.sentPlan ? undefined : plan,
            });

            this.sentPlan = plan;

            return created;
        }, this.signal);

        this.upload = upload.id;
        this.token = upload.token;
        this.partSize = upload.partSize;
        upload.parts.forEach((part) => this.done.add(part));
    }

    protected async move(connection: IConnection, request: IPartRequest) {
        const start = request.part * this.partSize;
        const length = partLength(this.size, this.partSize, request.part);

        if (connection.sendFile) {
            await connection.sendFile(request, { file: this.file, offset: start, length, patches: this.patches });
            return;
        }

        const data = new Uint8Array(await this.file.slice(start, start + length).arrayBuffer());

        applyPatches(data, start, this.patches);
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
