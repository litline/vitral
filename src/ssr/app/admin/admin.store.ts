import { computed, inject, Injectable, signal } from '@angular/core';

import { TranslocoService } from '@jsverse/transloco';

import { ApplicationMember, ApplicationProfileSave } from '@litline/bia';

import {
    Access,
    AdminLink,
    Claim,
    ClaimDecision,
    Limits,
    Permission,
    Person,
    Profile,
    ProfileUpdate,
    Storage,
    StorageUpdate,
} from '@package';

import { CommonTokens } from '@common/common.tokens';
import { SessionStore } from '@common/stores/session.store';

import { BIA } from './bia.token';
import { accessError } from './functions/access-error.function';
import { IMember } from './interfaces/member.interface';

/** The profiles that `scripts/grant-access.mjs` creates */
const USUAL = ['user', 'no-links', 'read-only', 'moderation', 'support', 'admin'];

/** What the administration shows. Who can do what is changed in Bia, with the session of who administrates */
@Injectable()
export class AdminStore {
    private readonly api = inject(CommonTokens.API);
    private readonly session = inject(SessionStore);
    private readonly transloco = inject(TranslocoService);
    private readonly bia = inject(BIA)(this.session.me()?.authUrl ?? '').applications;

    private readonly people = signal<Person[]>([]);
    /** The only ones with the name of who has never entered */
    private readonly known = signal<ApplicationMember[]>([]);

    /** The ones that wait, first */
    public readonly claims = signal<Claim[]>([]);
    public readonly pending = computed(() => this.claims().filter(({ state }) => state === 'open').length);
    public readonly links = signal<AdminLink[]>([]);
    public readonly storage = signal<Storage | undefined>(undefined);
    public readonly access = signal<Access | undefined>(undefined);
    public readonly profiles = computed(() => this.access()?.profiles ?? []);
    /** Text of why Bia does not answer. Everything can be seen, but not who can do what changed */
    public readonly failure = signal<string | undefined>(undefined);

    /** Whoever has entered, and whoever could */
    public readonly members = computed<IMember[]>(() => {
        const entered = this.people().map((person) => ({
            id: person.id,
            name: person.name,
            profiles: person.profiles,
            person,
            ...(person.application && { application: person.application }),
        }));
        const seen = new Set(entered.map(({ id, application }) => application ?? id));
        const waiting = new Map<string, IMember>();

        for (const { name, members } of this.profiles()) {
            for (const { id, kind } of members) {
                if ((kind === 'user' || kind === 'application') && !seen.has(id)) {
                    const member = waiting.get(id) ?? {
                        id,
                        name: kind === 'user' ? this.nameOf(id) : id,
                        profiles: [],
                        ...(kind === 'application' && { application: id }),
                    };

                    waiting.set(id, { ...member, profiles: [...member.profiles, name] });
                }
            }
        }

        return [...entered, ...waiting.values()];
    });

    /** Only what it can see */
    public async load() {
        const ask = <T>(permission: Permission, call: () => Promise<T>) =>
            this.session.can(permission) ? call() : undefined;
        const [people, access, storage, links, claims] = await Promise.all([
            ask('people:view', () => this.api.admin.people()),
            ask('people:view', () => this.api.admin.access()),
            ask('storage:view', () => this.api.admin.storage()),
            ask('links:view', () => this.api.admin.links()),
            ask('claims:view', () => this.api.admin.claims()),
        ]);

        this.people.set(people ?? []);
        this.access.set(access);
        this.storage.set(storage);
        this.links.set(links ?? []);
        this.claims.set(claims ?? []);
        await this.meet();
    }

    /** Its title, the usual one when it comes with Vitral, or its name */
    public titleOf(name: string) {
        const { title } = this.profiles().find((profile) => profile.name === name) ?? {};

        return (
            title ?? (USUAL.includes(name) ? this.transloco.translate<string>(`admin.profiles.names.${name}`) : name)
        );
    }

    /** The identity when nobody knows it */
    public nameOf(id: string) {
        return (
            this.people().find((person) => person.id === id)?.name ??
            this.known().find((member) => member.id === id)?.name ??
            // As Keto calls another application
            id.replace(/^ServiceAccount:/, '')
        );
    }

    /** Accounts of Bia, by the start of the email or the name */
    public search(text: string) {
        return this.bia.search(this.access()!.application, text);
    }

    public permissionsOf(id: string) {
        return this.api.admin.permissions(id);
    }

    public async setProfiles(id: string, profiles: string[]) {
        await this.bia.saveMember(this.access()!.application, id, { profiles });
        await this.reread();
        await this.meet();
    }

    public async setLimits(id: string, limits: Limits) {
        await this.api.admin.setLimits(id, limits);
        this.people.set(await this.api.admin.people());
    }

    /** What it gives is of Bia, and the rest of Vitral: `update` is missing when it has not changed */
    public async saveProfile(name: string, gives: ApplicationProfileSave, update?: ProfileUpdate) {
        await this.bia.saveProfile(this.access()!.application, name, gives);

        try {
            if (update) {
                await this.api.admin.updateProfile(name, update);
            }
        } finally {
            await this.reread();
        }
    }

    public async deleteProfile({ name }: Profile) {
        await this.bia.deleteProfile(this.access()!.application, name);
        await this.reread();
    }

    public async closeLink({ id }: AdminLink, reason: string) {
        try {
            await this.api.admin.closeLink(id, reason);
        } finally {
            // Also when it was closed already
            this.links.set(await this.api.admin.links());
        }
    }

    public async closeLinksOf(id: string, reason: string) {
        await this.api.admin.closeLinksOf(id, reason);
        await this.load();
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

    public activity(before?: number) {
        return this.api.admin.activity(before);
    }

    /** Vitral remembers for a moment what Keto says: it has to know that it has changed, and who did it */
    private async reread() {
        try {
            this.access.set(await this.api.admin.refreshAccess());
        } catch (error) {
            // It has just taken away its own permission: it was done, and there is nothing else to see
            if ((error as { status?: number }).status !== 403) {
                throw error;
            }
        }

        await this.session.refresh();

        if (this.session.can('people:view')) {
            this.people.set(await this.api.admin.people());
        }
    }

    /** Asks Bia for the names, which also says whether it is there */
    private async meet() {
        const { application } = this.access() ?? {};

        if (!application || !this.session.can('members')) {
            return;
        }

        try {
            this.known.set(await this.bia.members(application));
            this.failure.set(undefined);
        } catch (error) {
            this.failure.set(accessError(error));
        }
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
