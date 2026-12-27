import { DialogRef } from '@angular/cdk/dialog';
import { DatePipe } from '@angular/common';
import { Component, computed, inject, signal, viewChild } from '@angular/core';
import { firstValueFrom } from 'rxjs';

import { TranslocoPipe } from '@jsverse/transloco';

import { LlAlert } from '@litline/design/alert';
import { LlButton } from '@litline/design/button';
import { LlCheckbox } from '@litline/design/checkbox';
import { LL_DIALOG, LL_DIALOG_DATA, LlDialog } from '@litline/design/dialog';

import { Limits, Permission, Profile } from '@package';

import { BytesPipe } from '@common/pipes/bytes.pipe';
import { FeedbackService } from '@common/services/feedback.service';
import { SessionStore } from '@common/stores/session.store';

import { AdminStore } from '../../admin.store';
import { accessError } from '../../functions/access-error.function';
import { AREA_NAMES, covers, hasPermission, toLevels } from '../../functions/levels.function';
import { IMember } from '../../interfaces/member.interface';
import { LimitsFields } from '../limits-fields/limits-fields';
import { IReasonDialogData, ReasonDialog } from '../reason-dialog/reason-dialog';

const NOTHING: Limits = { quota: null, maxFile: null, maxLinks: null };
const NAMES = ['quota', 'maxFile', 'maxLinks'] as const;

/** Card of someone: its profiles, what they let it do, its limits and its links. Never its files */
@Component({
    selector: 'app-person-dialog',
    imports: [...LL_DIALOG, BytesPipe, DatePipe, LimitsFields, LlAlert, LlButton, LlCheckbox, TranslocoPipe],
    templateUrl: './person-dialog.html',
    styleUrl: './person-dialog.scss',
})
export class PersonDialog {
    protected readonly ref = inject<DialogRef<void>>(DialogRef);
    protected readonly data = inject<{ member: IMember; store: AdminStore }>(LL_DIALOG_DATA);
    protected readonly session = inject(SessionStore);
    private readonly dialog = inject(LlDialog);
    private readonly feedback = inject(FeedbackService);

    protected readonly store = this.data.store;
    protected readonly person = this.data.member.person;
    protected readonly working = signal(false);
    protected readonly chosen = signal<ReadonlySet<string>>(new Set(this.data.member.profiles));
    protected readonly limits = signal<Limits>(this.person?.own ?? NOTHING);
    /** What Vitral lets it do now, whoever gave it */
    private readonly current = signal<Permission[] | undefined>(undefined);
    protected readonly fields = viewChild(LimitsFields);

    protected readonly profiles = computed(() =>
        this.store.profiles().map((profile) => ({
            ...profile,
            title: this.store.titleOf(profile.name),
            covered: covers(this.session.me()?.permissions ?? [], profile),
        })),
    );
    private readonly given = computed(() => this.profiles().filter(({ name }) => this.chosen().has(name)));
    /** What it will be able to do with what is chosen */
    protected readonly can = computed(() => {
        const permissions = this.given().flatMap((profile) => profile.permissions);

        if (!hasPermission(permissions, 'use')) {
            return undefined;
        }

        const levels = toLevels(permissions);

        return [
            ...(permissions.includes('configure') ? ['configure'] : []),
            ...(hasPermission(permissions, 'members') ? ['members'] : []),
            ...AREA_NAMES.filter((area) => levels[area] !== 'none').map((area) => `${area}.${levels[area]}`),
        ];
    });
    /** Something that no profile explains: it was given in Bia, to it or to a group */
    protected readonly more = computed(() => {
        const before = this.store.profiles().filter(({ name }) => this.data.member.profiles.includes(name));
        const explained = before.flatMap(({ permissions }) => permissions);

        return !!this.current()?.some(
            (permission) =>
                !hasPermission(explained, permission) &&
                !(permission === 'people:view' && hasPermission(explained, 'members')),
        );
    });
    /** Its links stop opening, but they are not lost */
    protected readonly pausing = computed(
        () =>
            !!this.person?.shares &&
            !hasPermission(
                this.given().flatMap((profile) => profile.permissions),
                'sharing:manage',
            ) &&
            this.newProfiles(),
    );
    protected readonly newProfiles = computed(
        () => [...this.chosen()].sort().join() !== [...this.data.member.profiles].sort().join(),
    );
    private readonly newLimits = computed(
        () => !!this.person && NAMES.some((name) => this.limits()[name] !== this.person!.own[name]),
    );
    protected readonly changed = computed(() => this.newProfiles() || this.newLimits());

    /** The limits without its own: the most generous of its profiles, or the ones of everybody */
    protected readonly inherited = computed<Partial<Limits>>(() => {
        const storage = this.store.storage();
        const everybody: Partial<Limits> = storage
            ? { quota: storage.defaultQuota, maxFile: storage.maxFile, maxLinks: storage.maxLinks }
            : {};

        return Object.fromEntries(
            NAMES.map((name) => {
                const said = this.given().flatMap(({ limits }) => limits[name] ?? []);

                return [name, said.length ? Math.max(...said) : everybody[name]];
            }),
        );
    });

    constructor() {
        if (this.person) {
            // Without it, the card only says less
            this.store.permissionsOf(this.person.id).then(
                (permissions) => this.current.set(permissions),
                () => {},
            );
        }
    }

    protected toggle({ name }: Profile, has: boolean) {
        this.chosen.update((chosen) => new Set(has ? [...chosen, name] : [...chosen].filter((one) => one !== name)));
    }

    protected async save() {
        const { id } = this.data.member;

        this.working.set(true);
        const saved = await this.feedback.attempt(async () => {
            if (this.newProfiles()) {
                await this.store.setProfiles(id, [...this.chosen()]);
            }

            if (this.newLimits()) {
                await this.store.setLimits(id, this.limits());
            }
        }, accessError);
        this.working.set(false);

        if (saved) {
            this.ref.close();
        }
    }

    protected async closeLinks() {
        const { id, name, shares: count } = this.person!;
        const reason = await firstValueFrom(
            this.dialog.open<string>(ReasonDialog, {
                data: { key: 'admin.links.closeAll', params: { name, count } } satisfies IReasonDialogData,
            }).closed,
            { defaultValue: undefined },
        );

        // An empty one is also an answer
        if (reason !== undefined && (await this.feedback.attempt(() => this.store.closeLinksOf(id, reason)))) {
            this.ref.close();
        }
    }
}
