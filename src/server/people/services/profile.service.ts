import { inject, injectable } from 'inversify';

import { Limits, ProfileUpdate } from '../../../package';

import { DatabaseTokens, IDatabase } from '../../crosscutting/database';

import { IProfileService } from '../interfaces/profile.service.interface';

@injectable()
export class ProfileService implements IProfileService {
    constructor(@inject(DatabaseTokens.IDatabase) private readonly database: IDatabase) {}

    public async all() {
        const rows = await this.database.query<Limits & { name: string; title: string | null }>(
            'select name, title, quota, max_file as "maxFile", max_links as "maxLinks" from profiles',
        );

        return new Map(rows.map(({ name, title, ...limits }) => [name, { ...(title && { title }), limits }]));
    }

    public async save(name: string, { title, limits: { quota, maxFile, maxLinks } }: ProfileUpdate) {
        await this.database.query(
            `insert into profiles (name, title, quota, max_file, max_links) values ($1, $2, $3, $4, $5)
             on conflict (name) do update set title = excluded.title, quota = excluded.quota,
                max_file = excluded.max_file, max_links = excluded.max_links`,
            [name, title?.trim() || null, quota, maxFile, maxLinks],
        );
    }

    public async delete(name: string) {
        await this.database.query('delete from profiles where name = $1', [name]);
    }
}
