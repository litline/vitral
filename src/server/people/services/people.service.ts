import { inject, injectable } from 'inversify';

import { MeUpdate, Person } from '../../../package';

import { notFound } from '../../crosscutting/common/errors/http-error';
import { DatabaseTokens, IDatabase } from '../../crosscutting/database';

import { IPeopleService, IUser } from '../interfaces';
import { IPersonSettings } from '../interfaces/people.service.interface';

type PersonRow = Omit<Person, 'email' | 'lastSeenAt'> & { email: string | null; lastSeenAt: Date };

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

    public async list(): Promise<Person[]> {
        const rows = await this.database.query<PersonRow>(
            `select id, name, email, quota, last_seen_at as "lastSeenAt", can_share as "canShare",
                (select count(*) from shares where owner_id = users.id and closed_at is null
                    and (expires_at is null or expires_at > now()))::int as shares,
                (select count(*) from files where owner_id = users.id)::int as files,
                ((select coalesce(sum(size), 0) from files where owner_id = users.id)
                    + (select coalesce(sum(size), 0) from uploads where owner_id = users.id))::bigint as used
             from users order by lower(name), id`,
        );

        return rows.map(({ email, lastSeenAt, ...row }) => ({
            ...row,
            ...(email && { email }),
            lastSeenAt: lastSeenAt.toISOString(),
        }));
    }

    public async names() {
        const rows = await this.database.query<{ id: string; name: string }>('select id, name from users');

        return new Map(rows.map(({ id, name }) => [id, name]));
    }

    public async setQuota(id: string, quota: number | null) {
        const changed = await this.database.query('update users set quota = $2 where id = $1 returning id', [id, quota]);

        if (!changed.length) {
            throw notFound('Person');
        }
    }

    public async settings(id: string) {
        const [settings] = await this.database.query<IPersonSettings>(
            'select remove_location as "removeLocation", can_share as "canShare" from users where id = $1',
            [id],
        );

        return settings ?? { removeLocation: false, canShare: true };
    }

    public async setSettings(id: string, { removeLocation }: MeUpdate) {
        await this.database.query('update users set remove_location = $2 where id = $1', [id, removeLocation]);
    }
}
