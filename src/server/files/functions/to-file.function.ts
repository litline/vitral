import { VitralFile } from '../../../package';

/** Columns of a file, as `toFile` needs them */
export const FILE_COLUMNS = `id, name, size, media_type as type, created_at as "createdAt", modified_at as "modifiedAt",
    description, tag_ids as "tagIds", ready, trashed_at as "trashedAt", path, metadata,
    location is not null as "hasLocation"`;

type Dates = 'createdAt' | 'modifiedAt' | 'trashedAt';

export type IFileRow = Omit<VitralFile, Dates> & { createdAt: Date; modifiedAt: Date | null; trashedAt: Date | null };

export const toFile = (row: IFileRow): VitralFile => {
    const { id, name, size, type, description, tagIds, ready, createdAt, modifiedAt, trashedAt } = row;
    const { path, metadata, hasLocation } = row;

    return {
        id,
        name,
        size,
        type,
        description,
        tagIds,
        ready,
        path,
        metadata,
        hasLocation,
        createdAt: createdAt.toISOString(),
        ...(modifiedAt && { modifiedAt: modifiedAt.toISOString() }),
        ...(trashedAt && { trashedAt: trashedAt.toISOString() }),
    };
};
