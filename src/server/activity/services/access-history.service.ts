import { inject, injectable } from 'inversify';

import { IAccessState } from '../../access';
import { applicationSubject } from '../../access/functions/application-subject.function';
import { DatabaseTokens, IDatabase } from '../../crosscutting/database';
import { IProfileService, PeopleTokens } from '../../people';

import { ActivityTokens } from '../activity.tokens';
import { IAccessHistoryService } from '../interfaces/access-history.service.interface';
import { IActivityService } from '../interfaces/activity.service.interface';

/** Any number, the same in every server */
const LOCK = 8_471_328;

type Kind = 'member' | 'permission';

interface ISeen {
    profile: string;
    kind: Kind;
    value: string;
}

const key = ({ profile, kind, value }: ISeen) => `${profile} ${kind} ${value}`;
const only = (from: ISeen[], than: ISeen[]) => {
    const known = new Set(than.map(key));

    return from.filter((one) => !known.has(key(one)));
};
const unique = (values: string[]) => [...new Set(values)];

@injectable()
export class AccessHistoryService implements IAccessHistoryService {
    constructor(
        @inject(DatabaseTokens.IDatabase) private readonly database: IDatabase,
        @inject(ActivityTokens.IActivityService) private readonly activityService: Pick<IActivityService, 'note'>,
        @inject(PeopleTokens.IProfileService) private readonly profileService: Pick<IProfileService, 'delete'>,
    ) {}

    public async see({ profiles }: IAccessState, actor?: string) {
        const now = profiles.flatMap(({ name: profile, permissions, members }): ISeen[] => [
            ...permissions.map((value) => ({ profile, kind: 'permission' as const, value })),
            ...members.flatMap(({ id, kind }) =>
                kind === 'user' || kind === 'application'
                    ? { profile, kind: 'member' as const, value: kind === 'user' ? id : applicationSubject(id) }
                    : [],
            ),
        ]);
        const gone = await this.database.transaction(async (transaction) => {
            // Two at once would write the same change
            await transaction.query('select pg_advisory_xact_lock($1)', [LOCK]);

            const before = await transaction.query<ISeen>('select profile, kind, value from access_seen');
            const added = only(now, before);
            const removed = only(before, now);

            if (!added.length && !removed.length) {
                return [];
            }

            await transaction.query(
                `delete from access_seen using jsonb_to_recordset($1::jsonb) as old (profile text, kind text, value text)
                 where access_seen.profile = old.profile and access_seen.kind = old.kind and access_seen.value = old.value`,
                [JSON.stringify(removed)],
            );
            await transaction.query(
                `insert into access_seen (profile, kind, value)
                 select profile, kind, value
                 from jsonb_to_recordset($1::jsonb) as fresh (profile text, kind text, value text)`,
                [JSON.stringify(added)],
            );

            // The first time everything is new, and nobody has just changed it
            return before.length ? this.write(transaction, before, now, added, removed, actor) : [];
        });

        // Another one with the same name does not get its limits
        for (const profile of gone) {
            await this.profileService.delete(profile);
        }
    }

    /** Returns the profiles that do not exist anymore */
    private async write(
        database: IDatabase,
        before: ISeen[],
        now: ISeen[],
        added: ISeen[],
        removed: ISeen[],
        actor?: string,
    ) {
        const names = (seen: ISeen[]) => unique(seen.map(({ profile }) => profile));
        const values = (seen: ISeen[], kind: Kind, profile: string) =>
            seen.flatMap((one) => (one.kind === kind && one.profile === profile ? one.value : []));
        const profilesOf = (seen: ISeen[], person: string) =>
            seen.flatMap(({ kind, profile, value }) => (kind === 'member' && value === person ? profile : []));
        const gone = names(before).filter((name) => !names(now).includes(name));

        for (const profile of names([...added, ...removed])) {
            const more = values(added, 'permission', profile);
            const less = values(removed, 'permission', profile);
            const fresh = !names(before).includes(profile);

            if (gone.includes(profile)) {
                await this.activityService.note({ action: 'profile.delete', actor, details: { profile } }, database);
            } else if (more.length || less.length) {
                await this.activityService.note(
                    {
                        action: fresh ? 'profile.create' : 'profile.update',
                        actor,
                        details: { profile, added: more, removed: less },
                    },
                    database,
                );
            }
        }

        // Whoever loses a profile because it was deleted is already said
        const members = [...added, ...removed.filter(({ profile }) => !gone.includes(profile))].filter(
            ({ kind }) => kind === 'member',
        );

        for (const target of unique(members.map(({ value }) => value))) {
            await this.activityService.note(
                {
                    action: 'member.update',
                    actor,
                    target,
                    details: {
                        added: profilesOf(added, target),
                        removed: profilesOf(removed, target).filter((profile) => !gone.includes(profile)),
                    },
                },
                database,
            );
        }

        return gone;
    }
}
