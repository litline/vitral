import { inject, injectable } from 'inversify';

import { Access, AccessMember, AccessRole } from '../../../package';

import { CommonTokens, IEnvironmentService } from '../../crosscutting/common';
import { unavailable } from '../../crosscutting/common/errors/http-error';

import { IAccessService, IPermissions } from '../interfaces/access.service.interface';

interface ITuple {
    subject_id?: string;
    subject_set?: { namespace: string; object: string };
}

const PERMISSIONS = ['use', 'configure'] as const;

/** How long a permission is remembered. Taking it away takes this much to be noticed */
const MEMORY = 30_000;

/**
 * Permissions, which live in Keto. We only read them: whoever can write there can do anything in every application,
 * so they are changed in Bia, with the session of who does it
 */
@injectable()
export class AccessService implements IAccessService {
    private readonly known = new Map<string, { until: number; permissions: Promise<IPermissions> }>();

    constructor(
        @inject(CommonTokens.IEnvironmentService)
        private readonly environment: Pick<IEnvironmentService, 'ketoApplication' | 'ketoReadUrl'>,
    ) {}

    public permissions(userId: string): Promise<IPermissions> {
        const now = Date.now();
        const known = this.known.get(userId);

        if (known && known.until > now) {
            return known.permissions;
        }

        // Whoever left is forgotten
        this.known.forEach(({ until }, id) => until <= now && this.known.delete(id));

        const permissions = this.ask(userId);
        this.known.set(userId, { until: now + MEMORY, permissions });
        permissions.catch(() => this.known.delete(userId));

        return permissions;
    }

    public async get(names: Map<string, string>): Promise<Access> {
        const application = this.environment.ketoApplication;
        const permissions = await Promise.all(
            PERMISSIONS.map(async (name) => {
                const relation = `app.${name}`;
                const tuples = await this.tuples({ namespace: 'Application', object: application, relation });
                const roles = [...new Set(tuples.flatMap(({ subject_set }) => subject_set?.object ?? []))];

                return { name, relation, roles: await Promise.all(roles.map((role) => this.role(role, names))) };
            }),
        );

        return { application, permissions };
    }

    private async ask(userId: string): Promise<IPermissions> {
        const [use, configure] = await Promise.all(
            PERMISSIONS.map(async (relation) => {
                const { allowed } = await this.call<{ allowed: boolean }>('/relation-tuples/check/openapi', {
                    namespace: 'Application',
                    object: this.environment.ketoApplication,
                    relation,
                    subject_id: userId,
                });

                return allowed === true;
            }),
        );

        // Whoever administrates it can also enter
        return { use: use || configure, configure };
    }

    private async role(name: string, names: Map<string, string>): Promise<AccessRole> {
        const tuples = await this.tuples({ namespace: 'Role', object: name });
        const members = tuples.flatMap(({ subject_id, subject_set }): AccessMember[] => {
            if (subject_id) {
                const known = names.get(subject_id);

                return [{ id: subject_id, kind: 'user', ...(known && { name: known }) }];
            }

            return subject_set
                ? [{ id: subject_set.object, kind: subject_set.namespace === 'Group' ? 'group' : 'role' }]
                : [];
        });

        // Keto lets the same tuple be written twice
        return { name, members: [...new Map(members.map((member) => [`${member.kind}:${member.id}`, member])).values()] };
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

    private async call<T>(path: string, query: Record<string, string>): Promise<T> {
        const url = `${this.environment.ketoReadUrl}${path}?${new URLSearchParams(query)}`;
        const response = await fetch(url, { signal: AbortSignal.timeout(5000) }).catch((cause: unknown) => {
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
