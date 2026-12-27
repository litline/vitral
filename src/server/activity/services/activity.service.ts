import { inject, injectable } from 'inversify';

import { Activity } from '../../../package';

import { CommonTokens, ILoggerService } from '../../crosscutting/common';
import { DatabaseTokens, IDatabase } from '../../crosscutting/database';

import { IActivityService, INote } from '../interfaces/activity.service.interface';

const PAGE = 50;

interface IActivityRow {
    id: number;
    at: Date;
    action: Activity['action'];
    actorId: string | null;
    actorName: string | null;
    targetId: string | null;
    targetName: string | null;
    details: Record<string, unknown>;
}

const who = (id: string | null, name: string | null) => (id ? { id, ...(name && { name }) } : undefined);

@injectable()
export class ActivityService implements IActivityService {
    constructor(
        @inject(DatabaseTokens.IDatabase) private readonly database: IDatabase,
        @inject(CommonTokens.ILoggerService) private readonly loggerService: Pick<ILoggerService, 'audit'>,
    ) {}

    public async note({ action, actor, target, details = {} }: INote, database = this.database) {
        await database.query(
            'insert into activity (actor_id, action, target_id, details) values ($1, $2, $3, $4::jsonb)',
            [actor ?? null, action, target ?? null, JSON.stringify(details)],
        );
        this.loggerService.audit(action, { user: actor, ...(target && { target }), ...details });
    }

    public async list(before?: number) {
        const rows = await this.database.query<IActivityRow>(
            `select a.id, at, action, details, actor_id as "actorId", actors.name as "actorName",
                target_id as "targetId", targets.name as "targetName"
             from activity a left join users actors on actors.id = actor_id
                left join users targets on targets.id::text = target_id
             where $1::bigint is null or a.id < $1 order by a.id desc limit ${PAGE + 1}`,
            [before ?? null],
        );
        const items = rows.slice(0, PAGE).map(({ id, at, action, details, ...row }): Activity => {
            const actor = who(row.actorId, row.actorName);
            const target = who(row.targetId, row.targetName);

            return { id, at: at.toISOString(), action, details, ...(actor && { actor }), ...(target && { target }) };
        });

        return { items, ...(rows.length > PAGE && { next: items[PAGE - 1].id }) };
    }

    public async clean() {
        await this.database.query(`delete from activity where at < now() - interval '1 year'`);
    }
}
