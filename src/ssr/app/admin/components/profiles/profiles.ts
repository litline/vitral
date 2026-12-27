import { Component, computed, inject } from '@angular/core';

import { TranslocoPipe } from '@jsverse/transloco';

import { LlAlert } from '@litline/design/alert';
import { LlButton, LlIconButton } from '@litline/design/button';
import { LlDialog } from '@litline/design/dialog';
import { LlIcon } from '@litline/design/icon';

import { Permission, Profile } from '@package';

import { BytesPipe } from '@common/pipes/bytes.pipe';
import { SessionStore } from '@common/stores/session.store';

import { AdminStore } from '../../admin.store';
import { AREA_NAMES, hasPermission, toLevels } from '../../functions/levels.function';
import { ProfileDialog } from '../profile-dialog/profile-dialog';

/** What each profile gives, one next to the other: a row for each thing and a column for each profile */
@Component({
    selector: 'app-profiles',
    imports: [BytesPipe, LlAlert, LlButton, LlIcon, LlIconButton, TranslocoPipe],
    templateUrl: './profiles.html',
    styleUrl: './profiles.scss',
})
export class Profiles {
    private readonly dialog = inject(LlDialog);

    protected readonly session = inject(SessionStore);
    protected readonly store = inject(AdminStore);
    protected readonly editable = computed(() => this.session.can('configure') && !this.store.failure());
    protected readonly limits = ['quota', 'maxFile', 'maxLinks'] as const;

    protected readonly columns = computed(() =>
        this.store.profiles().map((profile) => ({ ...profile, title: this.store.titleOf(profile.name) })),
    );
    /** What each one has in each row: nothing, all there is, or which part */
    protected readonly rows = computed(() => {
        const all = this.columns().map(({ name, permissions }) => ({
            name,
            permissions,
            levels: toLevels(permissions),
        }));
        const whole = (permission: Permission) => ({
            name: permission as string,
            cells: all.map(({ name, permissions }) => ({
                name,
                level: hasPermission(permissions, permission) ? 'yes' : 'none',
            })),
        });

        return [
            whole('use'),
            ...AREA_NAMES.map((area) => ({
                name: area as string,
                cells: all.map(({ name, levels }) => ({
                    name,
                    level: levels[area] !== 'none' && (area === 'uploads' || area === 'sharing') ? 'yes' : levels[area],
                })),
            })),
            whole('members'),
            whole('configure'),
        ];
    });
    protected readonly others = computed(() =>
        (this.store.access()?.others ?? []).map(({ subject }) => this.store.nameOf(subject)).join(', '),
    );

    protected open(profile?: Profile) {
        this.dialog.open(ProfileDialog, { variant: 'drawer', data: { profile, store: this.store } });
    }
}
