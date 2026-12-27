import { computed, inject, Injectable, signal } from '@angular/core';

import { Access, AccessMember, AccessRole, Claim, ClaimDecision, Person, Storage, StorageUpdate } from '@package';

import { CommonTokens } from '@common/common.tokens';
import { SessionStore } from '@common/stores/session.store';

import { BIA } from './bia.token';

type Permission = Access['permissions'][number];
type Tuple = {
    namespace: string;
    object: string;
    relation: string;
    subjectId?: string;
    subjectSet?: { namespace: string; object: string; relation: string };
};

/** Role that gives each permission. `npm run dev:setup` creates the same ones */
const ROLES: Record<string, string> = { use: 'user', configure: 'admin' };

@Injectable()
export class AdminStore {
    private readonly api = inject(CommonTokens.API);
    private readonly session = inject(SessionStore);
    private readonly bia = inject(BIA)(this.session.me()?.authUrl ?? '');

    public readonly people = signal<Person[]>([]);
    /** The ones that wait, first */
    public readonly claims = signal<Claim[]>([]);
    public readonly pending = computed(() => this.claims().filter(({ state }) => state === 'open').length);
    public readonly storage = signal<Storage | undefined>(undefined);
    public readonly access = signal<Access | undefined>(undefined);
    /** Only administrators of Bia can give and take permissions */
    public readonly grants = signal(false);

    public async load() {
        const [people, storage, access, claims] = await Promise.all([
            this.api.admin.people(),
            this.api.admin.storage(),
            this.api.admin.access(),
            this.api.admin.claims(),
        ]);

        this.people.set(people);
        this.storage.set(storage);
        this.access.set(access);
        this.claims.set(claims);
        this.grants.set(
            await this.bia.me
                .get()
                .then(({ admin }) => admin)
                .catch(() => false),
        );
    }

    public async setQuota({ id }: Person, quota: number | null) {
        await this.api.admin.setQuota(id, quota);
        this.people.set(await this.api.admin.people());
    }

    public async setSharing({ id }: Person, allowed: boolean) {
        await this.api.admin.setSharing(id, allowed);
        this.people.set(await this.api.admin.people());
    }

    public decide({ id }: Claim, decision: ClaimDecision) {
        return this.changeClaims(() => this.api.admin.decideClaim(id, decision));
    }

    /** Its files can be shared again */
    public unblock({ id }: Claim) {
        return this.changeClaims(() => this.api.admin.unblockClaim(id));
    }

    public async setStorage(limits: StorageUpdate) {
        await this.api.admin.setStorage(limits);
        this.storage.set(await this.api.admin.storage());
    }

    /** Accounts of Bia, by the start of the email or the name */
    public search(text: string) {
        return this.bia.admin.access.search(text);
    }

    public async grant({ name, relation, roles }: Permission, identity: string) {
        const application = this.access()!.application;
        const role = `${application}-${ROLES[name]}`;
        const tuples: Tuple[] = [{ namespace: 'Role', object: role, relation: 'members_user', subjectId: identity }];

        // The first one: the role does not give the permission yet
        if (!roles.some((other) => other.name === role)) {
            tuples.push({
                namespace: 'Application',
                object: application,
                relation,
                subjectSet: { namespace: 'Role', object: role, relation: '' },
            });
        }

        await this.bia.admin.keto.relationTuples.patch(tuples.map((tuple) => ({ action: 'insert', tuple })));
        this.access.set(await this.api.admin.access());
    }

    public async revoke({ name }: AccessRole, { id }: AccessMember) {
        await this.bia.admin.keto.relationTuples.patch([
            {
                action: 'delete',
                tuple: { namespace: 'Role', object: name, relation: 'members_user', subjectId: id },
            },
        ]);
        this.access.set(await this.api.admin.access());
    }

    private async changeClaims(work: () => Promise<void>) {
        try {
            await work();
        } finally {
            // Also when somebody else was faster
            this.claims.set(await this.api.admin.claims());
            // The menu says how many are left
            await this.session.refresh();
        }
    }
}
