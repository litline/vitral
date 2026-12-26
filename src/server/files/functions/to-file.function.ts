import { VitralFile } from '../../../package';

/** Columns of a file, as `toFile` needs them */
export const FILE_COLUMNS = 'id, name, size, media_type as type, created_at as "createdAt", modified_at as "modifiedAt"';

export interface IFileRow {
    id: string;
    name: string;
    size: number;
    type: string;
    createdAt: Date;
    modifiedAt: Date | null;
}

export const toFile = ({ id, name, size, type, createdAt, modifiedAt }: IFileRow): VitralFile => ({
    id,
    name,
    size,
    type,
    createdAt: createdAt.toISOString(),
    ...(modifiedAt && { modifiedAt: modifiedAt.toISOString() }),
});
