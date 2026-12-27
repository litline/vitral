import { inject, injectable } from 'inversify';
import { createHash } from 'node:crypto';
import { Readable } from 'node:stream';

import { Installer } from '../../../package';

import { HTTPError, notFound } from '../../crosscutting/common/errors/http-error';
import { DatabaseTokens, IDatabase } from '../../crosscutting/database';
import { IBlobDeletionService, IBlockIo, StorageTokens } from '../../storage';

import { parseInstaller, systemOf } from '../functions/parse-installer.function';
import { IInstallerService } from '../interfaces/installer.service.interface';

type IRow = Omit<Installer, 'system' | 'url' | 'size'> & { size: string };
type IPublished = Pick<Installer, 'format' | 'name' | 'version' | 'size' | 'sha256'> & { blob: string };

const COLUMNS = 'format, name, version, size, sha256, published_at as "publishedAt"';

/** What is in memory of each transfer */
const PIECE = 4 * 1024 * 1024;
const MAX_SIZE = 300 * 1024 * 1024;

@injectable()
export class InstallerService implements IInstallerService {
    constructor(
        @inject(DatabaseTokens.IDatabase) private readonly database: IDatabase,
        @inject(StorageTokens.IBlockIo) private readonly blockIo: Pick<IBlockIo, 'join' | 'read' | 'upload'>,
        @inject(StorageTokens.IBlobDeletionService) private readonly deletions: Pick<IBlobDeletionService, 'add'>,
    ) {}

    public async list() {
        const rows = await this.database.query<IRow>(`select ${COLUMNS} from installers order by format`);

        return rows.map((row) => this.toInstaller(row));
    }

    public async publish(name: string, content: AsyncIterable<Uint8Array>) {
        const known = parseInstaller(name);

        if (!known) {
            throw notFound('Installer');
        }

        const parts: string[] = [];

        try {
            const { size, sha256 } = await this.save(content, parts);
            const metadata = { app: 'vitral', kind: 'installer', name, date: new Date().toISOString() };
            const { id } = await this.blockIo.join(parts, metadata);

            return await this.replace({ ...known, name, size, sha256, blob: id }).catch(async (error) => {
                await this.deletions.add(this.database, [id]);
                throw error;
            });
        } finally {
            // Joined or not, they are not needed anymore
            await this.deletions.add(this.database, parts);
        }
    }

    public async open(name: string) {
        const [row] = await this.database.query<{ blob: string; size: string }>(
            'select blob_id as blob, size from installers where name = $1',
            [name],
        );

        if (!row) {
            throw notFound('Installer');
        }

        const size = Number(row.size);

        return { size, content: Readable.from(this.read(row.blob, size), { objectMode: false, highWaterMark: 1 }) };
    }

    private replace({ format, name, version, size, sha256, blob }: IPublished) {
        return this.database.transaction(async (transaction) => {
            const before = await transaction.query<{ blob: string }>(
                'delete from installers where format = $1 returning blob_id as blob',
                [format],
            );
            const [row] = await transaction.query<IRow>(
                `insert into installers (format, name, version, size, sha256, blob_id)
                 values ($1, $2, $3, $4, $5, $6) returning ${COLUMNS}`,
                [format, name, version, size, sha256, blob],
            );

            await this.deletions.add(
                transaction,
                before.map((one) => one.blob),
            );

            return this.toInstaller(row);
        });
    }

    /** `parts` is filled on the way: if it breaks, it is known what to delete */
    private async save(content: AsyncIterable<Uint8Array>, parts: string[]) {
        const hash = createHash('sha256');
        let size = 0;
        let waiting: Uint8Array[] = [];
        let length = 0;
        const send = async () => {
            const { id } = await this.blockIo.upload(new Uint8Array(Buffer.concat(waiting)), {
                app: 'vitral',
                kind: 'part',
            });

            parts.push(id);
            waiting = [];
            length = 0;
        };

        for await (const chunk of content) {
            size += chunk.length;

            if (size > MAX_SIZE) {
                throw new HTTPError(413, 'TOO_LARGE', `An installer has ${MAX_SIZE} bytes at most`);
            }

            hash.update(chunk);
            waiting.push(chunk);
            length += chunk.length;

            if (length >= PIECE) {
                await send();
            }
        }

        if (length) {
            await send();
        }

        if (!size) {
            throw new HTTPError(400, 'BAD_REQUEST', 'The installer is empty');
        }

        return { size, sha256: hash.digest('hex') };
    }

    private async *read(blob: string, size: number) {
        for (let offset = 0; offset < size; offset += PIECE) {
            yield await this.blockIo.read(blob, offset, Math.min(PIECE, size - offset));
        }
    }

    private toInstaller({ size, publishedAt, ...row }: IRow): Installer {
        return {
            ...row,
            system: systemOf(row.format),
            size: Number(size),
            publishedAt: new Date(publishedAt).toISOString(),
            url: `/api/installers/${row.name}`,
        };
    }
}
