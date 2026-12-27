import { inject, injectable } from 'inversify';

import { AdminLink } from '../../../package';

import { AccessTokens, IAccessService } from '../../access';
import { notFound } from '../../crosscutting/common/errors/http-error';
import { DatabaseTokens, IDatabase } from '../../crosscutting/database';

import { VISIBLE } from '../functions/visible-files.function';
import { ILinkService } from '../interfaces/link.service.interface';

const MAX = 1000;

interface ILinkRow extends Omit<AdminLink, 'createdAt' | 'expiresAt' | 'openedAt' | 'paused'> {
    createdAt: Date;
    expiresAt: Date | null;
    openedAt: Date | null;
}

@injectable()
export class LinkService implements ILinkService {
    constructor(
        @inject(DatabaseTokens.IDatabase) private readonly database: IDatabase,
        @inject(AccessTokens.IAccessService) private readonly accessService: Pick<IAccessService, 'permissions'>,
    ) {}

    public async list() {
        const rows = await this.database.query<ILinkRow>(
            `select s.id, title, jsonb_build_object('id', users.id, 'name', users.name) as owner,
                s.created_at as "createdAt", expires_at as "expiresAt",
                coalesce(expires_at <= now(), false) as expired, password_hash is not null as "hasPassword",
                opened, opened_at as "openedAt", inside.files, inside.size
             from shares s join users on users.id = owner_id cross join lateral (
                select count(*)::int as files, coalesce(sum(f.size), 0)::bigint as size
                from share_files sf join files f on f.id = sf.file_id where sf.share_id = s.id and ${VISIBLE}
             ) as inside
             where closed_at is null order by s.created_at desc, s.id limit ${MAX}`,
        );
        const owners = [...new Set(rows.map(({ owner }) => owner.id))];
        const sharing = new Map(
            await Promise.all(
                owners.map(
                    async (id) => [id, (await this.accessService.permissions(id)).has('sharing:manage')] as const,
                ),
            ),
        );

        return rows.map(({ createdAt, expiresAt, openedAt, ...row }): AdminLink => ({
            ...row,
            paused: !sharing.get(row.owner.id),
            createdAt: createdAt.toISOString(),
            ...(expiresAt && { expiresAt: expiresAt.toISOString() }),
            ...(openedAt && { openedAt: openedAt.toISOString() }),
        }));
    }

    public async close(id: string, reason?: string) {
        const [link] = await this.database.query<{ owner: string; title: string }>(
            `update shares set closed_at = now(), closed_by = 'admin', closed_reason = $2
             where id = $1 and closed_at is null returning owner_id as owner, title`,
            [id, reason?.trim() || null],
        );

        if (!link) {
            throw notFound('Link');
        }

        return link;
    }

    public async closeOf(userId: string, reason?: string) {
        const rows = await this.database.query(
            `update shares set closed_at = now(), closed_by = 'admin', closed_reason = $2
             where owner_id = $1 and closed_at is null returning id`,
            [userId, reason?.trim() || null],
        );

        return rows.length;
    }
}
