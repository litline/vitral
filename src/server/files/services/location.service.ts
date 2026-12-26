import { inject, injectable } from 'inversify';

import { FilePatch } from '../../../package';
import { applyPatches, fromText } from '../../../metadata/functions/patches.function';
import { PART_SIZE, partCount, partLength } from '../../../transfer/protocol/parts.function';

import { conflict, notFound, unavailable } from '../../crosscutting/common/errors/http-error';
import { DatabaseTokens, IDatabase } from '../../crosscutting/database';
import { IBlobDeletionService, IBlockIo, StorageTokens } from '../../storage';

import { ILocationService } from '../interfaces/location.service.interface';

interface ILocated {
    name: string;
    size: number;
    blob: string;
    location: FilePatch[] | null;
}

/**
 * Blobs can not be changed, so it writes another one. Block IO only keeps what is different, and the rest of the file
 * does not take its space twice
 */
@injectable()
export class LocationService implements ILocationService {
    constructor(
        @inject(DatabaseTokens.IDatabase) private readonly database: IDatabase,
        @inject(StorageTokens.IBlockIo) private readonly blockIo: Pick<IBlockIo, 'join' | 'read' | 'upload'>,
        @inject(StorageTokens.IBlobDeletionService) private readonly deletions: IBlobDeletionService,
    ) {}

    public async remove(userId: string, id: string) {
        const [file] = await this.database.query<ILocated>(
            `select name, size, blob_id as blob, location from files
             where id = $1 and owner_id = $2 and trashed_at is null`,
            [id, userId],
        );

        if (!file) {
            throw notFound('File');
        }

        // Someone did it before
        if (!file.location) {
            return;
        }

        const { parts, blob } = await this.copy(id, userId, file);

        const changed = await this.database.transaction(async (transaction) => {
            const rows = await transaction.query(
                `update files set blob_id = $3, location = null
                 where id = $1 and blob_id = $2 and trashed_at is null returning id`,
                [id, file.blob, blob],
            );

            await this.deletions.add(transaction, [...parts, rows.length ? file.blob : blob]);

            return rows.length;
        });

        if (!changed) {
            throw conflict('FILE_CHANGED', 'The file changed meanwhile');
        }
    }

    /** Loose parts that are left by a failure are deleted by the cleaning */
    private async copy(id: string, owner: string, { name, size, blob, location }: ILocated) {
        const patches = location!.map(fromText);
        const parts: string[] = [];

        try {
            for (let part = 0; part < partCount(size, PART_SIZE); part++) {
                const offset = part * PART_SIZE;
                const data = await this.blockIo.read(blob, offset, partLength(size, PART_SIZE, part));

                applyPatches(data, offset, patches);
                parts.push((await this.blockIo.upload(data, { app: 'vitral', kind: 'part', id, owner })).id);
            }

            const date = new Date().toISOString();
            const whole = await this.blockIo.join(parts, { app: 'vitral', kind: 'file', id, owner, name, date });

            return { parts, blob: whole.id };
        } catch (cause) {
            throw Object.assign(unavailable('Block IO'), { cause });
        }
    }
}
