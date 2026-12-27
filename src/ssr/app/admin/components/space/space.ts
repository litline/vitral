import { Component, inject, linkedSignal, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';

import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';

import { LlAlert } from '@litline/design/alert';
import { LlButton } from '@litline/design/button';
import { LL_CARD } from '@litline/design/card';
import { LL_FORM_FIELD_DIRECTIVES } from '@litline/design/form-field';
import { LlInput } from '@litline/design/input';
import { LlMeter } from '@litline/design/meter';
import { LlSnackBar } from '@litline/design/snackbar';

import { BytesPipe } from '@common/pipes/bytes.pipe';
import { FeedbackService } from '@common/services/feedback.service';
import { SessionStore } from '@common/stores/session.store';

import { AdminStore } from '../../admin.store';

const GB = 1e9;

/** How much there is, and what counts for whoever has nothing else */
@Component({
    selector: 'app-space',
    imports: [
        ...LL_CARD,
        ...LL_FORM_FIELD_DIRECTIVES,
        BytesPipe,
        FormsModule,
        LlAlert,
        LlButton,
        LlInput,
        LlMeter,
        TranslocoPipe,
    ],
    templateUrl: './space.html',
    styleUrl: './space.scss',
})
export class Space {
    private readonly feedback = inject(FeedbackService);
    private readonly snackBar = inject(LlSnackBar);
    private readonly transloco = inject(TranslocoService);

    protected readonly session = inject(SessionStore);
    protected readonly store = inject(AdminStore);
    protected readonly working = signal(false);

    /** In GB, except the links */
    protected readonly limit = this.field(({ limit }) => limit / GB);
    protected readonly defaultQuota = this.field(({ defaultQuota }) => defaultQuota / GB);
    protected readonly maxFile = this.field(({ maxFile }) => (maxFile === null ? null : maxFile / GB));
    protected readonly maxLinks = this.field(({ maxLinks }) => maxLinks);

    protected async save() {
        const maxFile = this.maxFile();

        this.working.set(true);
        const saved = await this.feedback.attempt(() =>
            this.store.setStorage({
                limit: Math.round(this.limit()! * GB),
                defaultQuota: Math.round(this.defaultQuota()! * GB),
                maxFile: maxFile === null ? null : Math.round(maxFile * GB),
                maxLinks: this.maxLinks(),
            }),
        );
        this.working.set(false);

        if (saved) {
            this.snackBar.open(this.transloco.translate('saved'));
        }
    }

    /** What there is, until something else is written */
    private field(read: (storage: NonNullable<ReturnType<AdminStore['storage']>>) => number | null) {
        return linkedSignal<number | null>(() => read(this.store.storage()!));
    }
}
