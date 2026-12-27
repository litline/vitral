import { inject, injectable } from 'inversify';

import { Area, AREAS, Permission, Profile } from '../../../package';

import { CommonTokens, IEnvironmentService } from '../../crosscutting/common';
import { unavailable } from '../../crosscutting/common/errors/http-error';
import { DatabaseTokens, IDatabase } from '../../crosscutting/database';

import { APPLICATION_PERMISSIONS, AREA_PERMISSIONS, PERMISSIONS } from '../consts/permissions.const';
import { applicationSubject, clientOf } from '../functions/application-subject.function';
import { IAccessService, IAccessState } from '../interfaces/access.service.interface';

interface ITuple {
    namespace: string;
    object: string;
    relation: string;
    subject_id?: string;
    subject_set?: { namespace: string; object: string; relation: string };
}

interface IKnown {
    permissions: ReadonlySet<Permission>;
    profiles: string[];
}

/** How long a permission is remembered. Taking it away takes this much to be noticed */
const MEMORY = 30_000;
/** Most checks Keto accepts in one call, by default */
const BATCH = 10;

const MEMBERS = 'members_user';

const KINDS: Record<string, Profile['members'][number]['kind']> = { Group: 'group', ServiceAccount: 'application' };

/**
 * Permissions, which live in Keto: `Application:vitral` for the ones of all of it, `Resource:vitral/<area>` for each
 * part, and the profiles, which are the roles `Role:vitral/<profile>`. We only read them: whoever can write there can
 * do anything in every application, so they are changed in Bia, with the session of who does it
 */
@injectable()
export class AccessService implements IAccessService {
    private readonly known = new Map<string, { until: number; answer: Promise<IKnown> }>();

    constructor(
        @inject(CommonTokens.IEnvironmentService)
        private readonly environment: Pick<IEnvironmentService, 'ketoApplication' | 'ketoReadUrl'>,
        @inject(DatabaseTokens.IDatabase) private readonly database: Pick<IDatabase, 'query'>,
    ) {}

    public async permissions(userId: string) {
        return (await this.remember(userId)).permissions;
    }

    public async profiles(userId: string) {
        return (await this.remember(userId)).profiles;
    }

    public forget() {
        this.known.clear();
    }

    public async state(): Promise<IAccessState> {
        const application = this.environment.ketoApplication;
        const [whole, ...areas] = await Promise.all([
            this.tuples({ namespace: 'Application', object: application }),
            ...Object.keys(AREAS).map((area) =>
                this.tuples({ namespace: 'Resource', object: `${application}/${area}` }),
            ),
        ]);
        const profiles = new Map<string, Set<Permission>>();
        const others = new Map<string, Set<Permission>>();

        for (const tuple of [...whole, ...areas.flat()]) {
            const given = this.given(tuple);
            const profile = this.profileOf(tuple);
            const [held, name] = profile ? [profiles, profile] : [others, this.subjectOf(tuple)];

            if (given.length) {
                held.set(name, new Set([...(held.get(name) ?? []), ...given]));
            }
        }

        return {
            application,
            profiles: await Promise.all(
                [...profiles].sort(([one], [other]) => one.localeCompare(other)).map(async ([name, permissions]) => ({
                    name,
                    permissions: this.sort(permissions),
                    members: await this.members(name),
                })),
            ),
            others: [...others].map(([subject, permissions]) => ({ subject, permissions: this.sort(permissions) })),
        };
    }

    private remember(userId: string): Promise<IKnown> {
        const now = Date.now();
        const known = this.known.get(userId);

        if (known && known.until > now) {
            return known.answer;
        }

        // Whoever left is forgotten
        this.known.forEach(({ until }, id) => until <= now && this.known.delete(id));

        const answer = this.ask(userId);
        this.known.set(userId, { until: now + MEMORY, answer });
        answer.catch(() => this.known.delete(userId));

        return answer;
    }

    private async ask(userId: string): Promise<IKnown> {
        const subject = await this.subject(userId);
        const application = this.environment.ketoApplication;
        const checks = [
            ...APPLICATION_PERMISSIONS.map(({ permission, check }) => ({
                permission,
                tuple: { namespace: 'Application', object: application, relation: check },
            })),
            ...AREA_PERMISSIONS.map(({ permission, area, check }) => ({
                permission,
                tuple: { namespace: 'Resource', object: `${application}/${area}`, relation: check },
            })),
        ];
        const batches = Array.from({ length: Math.ceil(checks.length / BATCH) }, (_, index) =>
            checks.slice(index * BATCH, (index + 1) * BATCH),
        );
        const [roles, ...allowed] = await Promise.all([
            this.tuples({ namespace: 'Role', relation: MEMBERS, ...subject.query }),
            ...batches.map(async (batch) => {
                const { results = [] } = await this.call<{ results?: { allowed?: boolean }[] }>(
                    '/relation-tuples/batch/check',
                    {},
                    { tuples: batch.map(({ tuple }) => ({ ...tuple, ...subject.tuple })) },
                );

                return batch.flatMap(({ permission }, index) => (results[index]?.allowed === true ? permission : []));
            }),
        ]);
        const prefix = `${application}/`;

        return {
            permissions: this.imply(new Set(allowed.flat())),
            profiles: [...new Set(roles.map(({ object }) => object))]
                .filter((object) => object.startsWith(prefix))
                .map((object) => object.slice(prefix.length)),
        };
    }

    /** How Keto knows it, in an address and in a body. Another application is known here by the owner of its files */
    private async subject(userId: string) {
        const [application] = clientOf(userId)
            ? []
            : await this.database.query<{ id: string }>(
                  'select client_id as id from applications where user_id::text = $1',
                  [userId],
              );
        const object = clientOf(application ? applicationSubject(application.id) : userId);

        if (object === undefined) {
            return { query: { subject_id: userId }, tuple: { subject_id: userId } };
        }

        const set = { namespace: 'ServiceAccount', object, relation: '' };

        return {
            query: Object.fromEntries(Object.entries(set).map(([name, value]) => [`subject_set.${name}`, value])),
            tuple: { subject_set: set },
        };
    }

    private imply(permissions: Set<Permission>): ReadonlySet<Permission> {
        if (permissions.has('configure')) {
            return new Set(PERMISSIONS);
        }

        // It is the door: taking it away takes everything away
        if (!permissions.has('use')) {
            return new Set();
        }

        // Nobody can give a profile without seeing to whom
        return permissions.has('members') ? permissions.add('people:view') : permissions;
    }

    /** What a tuple gives, of what we know */
    private given({ namespace, object, relation }: ITuple): Permission[] {
        return namespace === 'Application'
            ? APPLICATION_PERMISSIONS.flatMap((one) => (one.relation === relation ? one.permission : []))
            : AREA_PERMISSIONS.flatMap(({ permission, area, relations }) =>
                  this.areaOf(object) === area && relations.some((start) => relation.startsWith(`${start}_`))
                      ? permission
                      : [],
              );
    }

    private areaOf(object: string) {
        return object.slice(this.environment.ketoApplication.length + 1) as Area;
    }

    private profileOf({ subject_set }: ITuple) {
        const prefix = `${this.environment.ketoApplication}/`;

        return subject_set?.namespace === 'Role' && !subject_set.relation && subject_set.object.startsWith(prefix)
            ? subject_set.object.slice(prefix.length)
            : undefined;
    }

    private subjectOf({ subject_id, subject_set }: ITuple) {
        return subject_set ? `${subject_set.namespace}:${subject_set.object}` : (subject_id ?? '');
    }

    private sort(permissions: Set<Permission>) {
        return PERMISSIONS.filter((permission) => permissions.has(permission));
    }

    private async members(profile: string): Promise<Profile['members']> {
        const tuples = await this.tuples({
            namespace: 'Role',
            object: `${this.environment.ketoApplication}/${profile}`,
        });
        const members = tuples.flatMap(({ subject_id, subject_set }): Profile['members'] => {
            if (subject_id) {
                return [{ id: subject_id, kind: 'user' }];
            }

            return subject_set
                ? [{ id: subject_set.object, kind: KINDS[subject_set.namespace] ?? 'role' }]
                : [];
        });

        // Keto lets the same tuple be written twice
        return [...new Map(members.map((member) => [`${member.kind}:${member.id}`, member])).values()];
    }

    /** Of every page */
    private async tuples(query: Record<string, string>): Promise<ITuple[]> {
        const tuples: ITuple[] = [];
        let page_token = '';

        do {
            const page = await this.call<{ relation_tuples?: ITuple[]; next_page_token?: string }>(
                '/relation-tuples',
                { ...query, ...(page_token && { page_token }) },
            );
            tuples.push(...(page.relation_tuples ?? []));
            page_token = page.next_page_token ?? '';
        } while (page_token);

        return tuples;
    }

    private async call<T>(path: string, query: Record<string, string>, body?: object): Promise<T> {
        const url = `${this.environment.ketoReadUrl}${path}?${new URLSearchParams(query)}`;
        const response = await fetch(url, {
            signal: AbortSignal.timeout(5000),
            ...(body && {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify(body),
            }),
        }).catch((cause: unknown) => {
            throw Object.assign(unavailable('Keto'), { cause });
        });

        if (response.ok) {
            return (await response.json()) as T;
        }

        // A namespace nobody has written in yet
        if (response.status === 404) {
            return {} as T;
        }

        throw Object.assign(unavailable('Keto'), { response });
    }
}
