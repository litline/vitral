import { notFound } from '../../crosscutting/common/errors/http-error';
import { IDatabase } from '../../crosscutting/database';

/** Fails if any is not of this person. Nothing in the database does it */
export async function checkTags(transaction: IDatabase, userId: string, ids: number[]) {
    const known = await transaction.query('select id from tags where owner_id = $1 and id = any($2::int[])', [
        userId,
        ids,
    ]);

    if (known.length < new Set(ids).size) {
        throw notFound('Tag');
    }
}
