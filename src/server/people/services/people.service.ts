import { inject, injectable } from 'inversify';

import { Limits, MeUpdate } from '../../../package';

import { notFound } from '../../crosscutting/common/errors/http-error';
import { DatabaseTokens, IDatabase } from '../../crosscutting/database';

import { IPeopleService, IPerson, IUser } from '../interfaces';

type PersonRow = Omit<IPerson, 'application' | 'email' | 'lastSeenAt' | 'own'> &
    Limits & { application: string | null; email: string | null; lastSeenAt: Date };

/** Who has entered some time. The accounts live in Ory: here is only what we need to show and to count */
@injectable()
export class PeopleService implements IPeopleService {
    constructor(@inject(DatabaseTokens.IDatabase) private readonly database: IDatabase) {}

    public async save({ id, name, email }: IUser) {
        await this.database.query(
            `insert into users (id, name, email) values ($1, $2, $3)
             on conflict (id) do update set name = excluded.name, email = excluded.email, last_seen_at = now()`,
            [id, name, email ?? null],
        );
    }

    public async list(): Promise<IPerson[]> {
        const rows = await this.database.query<PersonRow>(
            `select id, name, email, quota, max_file as "maxFile", max_links as "maxLinks", last_seen_at as "lastSeenAt",
                (select client_id from applications where user_id = users.id) as application,
                (select count(*) from shares where owner_id = users.id and closed_at is null
                    and (expires_at is null or expires_at > now()))::int as shares,
                (select count(*) from files where owner_id = users.id)::int as files,
                ((select coalesce(sum(size), 0) from files where owner_id = users.id)
                    + (select coalesce(sum(size), 0) from uploads where owner_id = users.id))::bigint as used
             from users order by lower(name), id`,
        );

        return rows.map(({ application, email, lastSeenAt, quota, maxFile, maxLinks, ...row }) => ({
            ...row,
            ...(application && { application }),
            ...(email && { email }),
            lastSeenAt: lastSeenAt.toISOString(),
            own: { quota, maxFile, maxLinks },
        }));
    }

    public async names() {
        const rows = await this.database.query<{ id: string; name: string }>('select id, name from users');

        return new Map(rows.map(({ id, name }) => [id, name]));
    }

    public async setLimits(id: string, { quota, maxFile, maxLinks }: Limits) {
        const changed = await this.database.query(
            'update users set quota = $2, max_file = $3, max_links = $4 where id = $1 returning id',
            [id, quota, maxFile, maxLinks],
        );

        if (!changed.length) {
            throw notFound('Person');
        }
    }

    public async settings(id: string) {
        const [settings] = await this.database.query<MeUpdate>(
            'select remove_location as "removeLocation" from users where id = $1',
            [id],
        );

        return settings ?? { removeLocation: false };
    }

    public async setSettings(id: string, { removeLocation }: MeUpdate) {
        await this.database.query('update users set remove_location = $2 where id = $1', [id, removeLocation]);
    }
}
