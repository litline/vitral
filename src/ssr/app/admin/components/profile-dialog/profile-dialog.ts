import { DialogRef } from '@angular/cdk/dialog';
import { Component, computed, inject, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';

import { TranslocoPipe } from '@jsverse/transloco';

import { LlButton } from '@litline/design/button';
import { LL_BUTTON_TOGGLE } from '@litline/design/button-toggle';
import { LL_DIALOG, LL_DIALOG_DATA } from '@litline/design/dialog';
import { LL_FORM_FIELD_DIRECTIVES } from '@litline/design/form-field';
import { LlInput } from '@litline/design/input';
import { LlSlideToggle } from '@litline/design/slide-toggle';

import { Area, AREAS, Level, Limits, Profile } from '@package';

import { FeedbackService } from '@common/services/feedback.service';

import { AdminStore } from '../../admin.store';
import { accessError } from '../../functions/access-error.function';
import { AREA_NAMES, hasPermission, Levels, toLevels } from '../../functions/levels.function';
import { slug } from '../../functions/slug.function';
import { LimitsFields } from '../limits-fields/limits-fields';

const NAMES = ['quota', 'maxFile', 'maxLinks'] as const;

/** Creates a profile, or changes what it is called, what it gives and its limits. All of them let enter */
@Component({
    selector: 'app-profile-dialog',
    imports: [
        ...LL_BUTTON_TOGGLE,
        ...LL_DIALOG,
        ...LL_FORM_FIELD_DIRECTIVES,
        FormsModule,
        LimitsFields,
        LlButton,
        LlInput,
        LlSlideToggle,
        TranslocoPipe,
    ],
    templateUrl: './profile-dialog.html',
    styleUrl: './profile-dialog.scss',
})
export class ProfileDialog {
    protected readonly ref = inject<DialogRef<void>>(DialogRef);
    protected readonly data = inject<{ profile?: Profile; store: AdminStore }>(LL_DIALOG_DATA);
    private readonly feedback = inject(FeedbackService);

    protected readonly store = this.data.store;
    protected readonly profile = this.data.profile;
    private readonly before = this.profile ? this.store.titleOf(this.profile.name) : '';
    private readonly gives = this.profile?.permissions ?? [];

    protected readonly working = signal(false);
    protected readonly title = signal(this.before);
    protected readonly configure = signal(this.gives.includes('configure'));
    protected readonly members = signal(hasPermission(this.gives, 'members'));
    protected readonly levels = signal<Levels>(toLevels(this.gives));
    protected readonly limits = signal<Limits>(this.profile?.limits ?? { quota: null, maxFile: null, maxLinks: null });
    protected readonly fields = viewChild.required(LimitsFields);

    /** The ones of its own first, and then the ones over the others */
    protected readonly areas = AREA_NAMES.map((name) => {
        const levels = AREAS[name] as readonly Level[];

        return { name, choices: levels.length > 1 ? ['none', ...levels] : undefined, level: levels[0] };
    });
    /** What counts for whoever does not have anything else */
    protected readonly everybody = computed<Partial<Limits>>(() => {
        const storage = this.store.storage();

        return storage ? { quota: storage.defaultQuota, maxFile: storage.maxFile, maxLinks: storage.maxLinks } : {};
    });

    protected choose(area: Area, level: Level | 'none') {
        this.levels.update((levels) => ({ ...levels, [area]: level }));
    }

    protected async save() {
        const title = this.title().trim();
        const name =
            this.profile?.name ??
            slug(
                title,
                this.store.profiles().map((profile) => profile.name),
            );
        const configure = this.configure();
        // The usual title is translated, until somebody chooses another
        const renamed = !this.profile || title !== this.before;
        const changed =
            renamed || NAMES.some((limit) => this.limits()[limit] !== (this.profile?.limits[limit] ?? null));

        await this.attempt(() =>
            this.store.saveProfile(
                name,
                {
                    permissions: [
                        'use',
                        ...(configure ? (['configure'] as const) : []),
                        ...(this.members() && !configure ? (['manageMembers'] as const) : []),
                    ],
                    // With everything, the rest would only be there to be forgotten when it is taken away
                    levels: configure ? {} : this.levels(),
                },
                changed ? { title: renamed ? title : (this.profile!.title ?? null), limits: this.limits() } : undefined,
            ),
        );
    }

    protected async remove() {
        const profile = this.profile!;
        const params = { name: this.before, count: profile.members.length };

        if (await this.feedback.confirm('admin.profiles.delete', params)) {
            await this.attempt(() => this.store.deleteProfile(profile));
        }
    }

    private async attempt(work: () => Promise<void>) {
        this.working.set(true);
        const done = await this.feedback.attempt(work, accessError);
        this.working.set(false);

        if (done) {
            this.ref.close();
        }
    }
}
