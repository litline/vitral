import { DatePipe } from '@angular/common';
import { afterNextRender, Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';

import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';

import { LlAlert } from '@litline/design/alert';
import { LlButton, LlIconButton } from '@litline/design/button';
import { LL_CARD } from '@litline/design/card';
import { LlDialog } from '@litline/design/dialog';
import { LL_FORM_FIELD_DIRECTIVES } from '@litline/design/form-field';
import { LlIcon } from '@litline/design/icon';
import { LlInput } from '@litline/design/input';
import { LlMeter } from '@litline/design/meter';
import { LlProgressBar } from '@litline/design/progress-bar';
import { LlSlideToggle } from '@litline/design/slide-toggle';
import { LlSnackBar } from '@litline/design/snackbar';
import { LL_TABLE } from '@litline/design/table';
import { LL_TABS } from '@litline/design/tabs';

import { Access, AccessMember, AccessRole, Person } from '@package';

import { BytesPipe } from '@common/pipes/bytes.pipe';
import { FeedbackService } from '@common/services/feedback.service';

import { AdminStore } from './admin.store';
import { Claims } from './components/claims/claims';
import { PersonPicker } from './components/person-picker/person-picker';
import { QuotaDialog } from './components/quota-dialog/quota-dialog';

const GB = 1e9;

/** Who uses Vitral, how much space there is and who can enter. Only for whoever administrates it */
@Component({
    selector: 'app-admin',
    imports: [
        ...LL_CARD,
        ...LL_FORM_FIELD_DIRECTIVES,
        ...LL_TABLE,
        ...LL_TABS,
        BytesPipe,
        Claims,
        DatePipe,
        FormsModule,
        LlAlert,
        LlButton,
        LlIcon,
        LlIconButton,
        LlInput,
        LlMeter,
        LlProgressBar,
        LlSlideToggle,
        PersonPicker,
        TranslocoPipe,
    ],
    providers: [AdminStore],
    templateUrl: './admin.html',
    styleUrl: './admin.scss',
})
export class Admin {
    private readonly dialog = inject(LlDialog);
    private readonly feedback = inject(FeedbackService);
    private readonly snackBar = inject(LlSnackBar);
    private readonly transloco = inject(TranslocoService);

    protected readonly store = inject(AdminStore);
    protected readonly state = signal<'loading' | 'ready' | 'error'>('loading');
    protected readonly columns = ['name', 'used', 'quota', 'sharing', 'seen', 'actions'];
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

    protected async changeSharing(person: Person, toggle: LlSlideToggle) {
        const allowed = toggle.checked();
        const { name, shares } = person;
        const accepted =
            allowed || !shares || (await this.feedback.confirm('admin.sharing', { name, count: shares }));

        if (accepted) {
            await this.attempt(() => this.store.setSharing(person, allowed));
        }

        // It may have stayed as it was
        toggle.checked.set(this.store.people().find(({ id }) => id === person.id)!.canShare);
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
