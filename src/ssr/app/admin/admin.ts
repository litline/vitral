import { DatePipe } from '@angular/common';
import { afterNextRender, Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';

import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';

import { LcAlert } from '@xutyxd/lucernario/alert';
import { LcButton, LcIconButton } from '@xutyxd/lucernario/button';
import { LC_CARD } from '@xutyxd/lucernario/card';
import { LcDialog } from '@xutyxd/lucernario/dialog';
import { LC_FORM_FIELD_DIRECTIVES } from '@xutyxd/lucernario/form-field';
import { LcIcon } from '@xutyxd/lucernario/icon';
import { LcInput } from '@xutyxd/lucernario/input';
import { LcMeter } from '@xutyxd/lucernario/meter';
import { LcProgressBar } from '@xutyxd/lucernario/progress-bar';
import { LcSnackBar } from '@xutyxd/lucernario/snackbar';
import { LC_TABLE } from '@xutyxd/lucernario/table';
import { LC_TABS } from '@xutyxd/lucernario/tabs';

import { Access, AccessMember, AccessRole, Person } from '@package';

import { BytesPipe } from '@common/pipes/bytes.pipe';

import { AdminStore } from './admin.store';
import { PersonPicker } from './components/person-picker/person-picker';
import { QuotaDialog } from './components/quota-dialog/quota-dialog';

const GB = 1e9;

/** Who uses Vitral, how much space there is and who can enter. Only for whoever administrates it */
@Component({
    selector: 'app-admin',
    imports: [
        ...LC_CARD,
        ...LC_FORM_FIELD_DIRECTIVES,
        ...LC_TABLE,
        ...LC_TABS,
        BytesPipe,
        DatePipe,
        FormsModule,
        LcAlert,
        LcButton,
        LcIcon,
        LcIconButton,
        LcInput,
        LcMeter,
        LcProgressBar,
        PersonPicker,
        TranslocoPipe,
    ],
    providers: [AdminStore],
    templateUrl: './admin.html',
    styleUrl: './admin.scss',
})
export class Admin {
    private readonly dialog = inject(LcDialog);
    private readonly snackBar = inject(LcSnackBar);
    private readonly transloco = inject(TranslocoService);

    protected readonly store = inject(AdminStore);
    protected readonly state = signal<'loading' | 'ready' | 'error'>('loading');
    protected readonly columns = ['name', 'used', 'quota', 'seen', 'actions'];
    /** In GB */
    protected readonly limit = signal<number | null>(null);
    protected readonly defaultQuota = signal<number | null>(null);

    constructor() {
        // Bia only knows the browser of who administrates
        afterNextRender(() => void this.load());
    }

    protected async load() {
        this.state.set('loading');

        try {
            await this.store.load();
            this.fill();
            this.state.set('ready');
        } catch {
            this.state.set('error');
        }
    }

    protected async changeQuota(person: Person) {
        const defaultQuota = this.store.storage()!.defaultQuota;
        const quota = await firstValueFrom(
            this.dialog.open<number | null>(QuotaDialog, { data: { person, defaultQuota } }).closed,
        );

        // Closed without choosing anything
        if (quota !== undefined) {
            await this.attempt(() => this.store.setQuota(person, quota));
        }
    }

    protected async saveStorage() {
        await this.attempt(() =>
            this.store.setStorage({
                limit: Math.round(this.limit()! * GB),
                defaultQuota: Math.round(this.defaultQuota()! * GB),
            }),
        );
        this.fill();
    }

    protected grant(permission: Access['permissions'][number], identity: string) {
        return this.attempt(() => this.store.grant(permission, identity));
    }

    protected async revoke(role: AccessRole, member: AccessMember) {
        const accepted = await firstValueFrom(
            this.dialog.confirm({
                title: this.text('admin.access.revoke.title'),
                message: this.text('admin.access.revoke.text', { name: member.name ?? member.id }),
                confirmText: this.text('admin.access.revoke.confirm'),
                cancelText: this.text('admin.access.revoke.cancel'),
                color: 'error',
            }),
            { defaultValue: false },
        );

        if (accepted) {
            await this.attempt(() => this.store.revoke(role, member));
        }
    }

    private fill() {
        const { limit, defaultQuota } = this.store.storage()!;

        this.limit.set(limit / GB);
        this.defaultQuota.set(defaultQuota / GB);
    }

    private async attempt(work: () => Promise<void>) {
        try {
            await work();
            this.snackBar.open(this.text('saved'));
        } catch {
            this.snackBar.open(this.text('error'), undefined, { color: 'error' });
        }
    }

    private text(key: string, params?: Record<string, string>) {
        return this.transloco.translate(key, params);
    }
}
