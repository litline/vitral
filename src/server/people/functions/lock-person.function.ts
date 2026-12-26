import { IDatabase } from '../../crosscutting/database';

/**
 * Until the transaction ends, nobody else changes the tags and folders of this person. Two changes that are fine one by
 * one could leave together a cycle, or a file with a tag that does not exist
 */
export async function lockPerson(transaction: IDatabase, userId: string) {
    // Not `for update`: it would also stop whoever adds a file or a session
    await transaction.query('select from users where id = $1 for no key update', [userId]);
}
