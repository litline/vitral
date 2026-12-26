import { DialogRef } from '@angular/cdk/dialog';
import { Component, inject, signal } from '@angular/core';

import { TranslocoPipe } from '@jsverse/transloco';

import { LcButton } from '@xutyxd/lucernario/button';
import { LC_DIALOG } from '@xutyxd/lucernario/dialog';
import { LcSlideToggle } from '@xutyxd/lucernario/slide-toggle';

import { FeedbackService } from '../../services/feedback.service';
import { SessionStore } from '../../stores/session.store';

/** What each one chooses for itself. It is saved as soon as it changes */
@Component({
    selector: 'app-settings-dialog',
    imports: [...LC_DIALOG, LcButton, LcSlideToggle, TranslocoPipe],
    template: `
        <lc-dialog-header>
            <h2 lcDialogTitle>{{ 'settings.title' | transloco }}</h2>
        </lc-dialog-header>
        <lc-dialog-content>
            <lc-slide-toggle [checked]="removeLocation()" (checkedChange)="change($event)">
                {{ 'settings.location' | transloco }}
            </lc-slide-toggle>
            <p class="lc-body-sm vitral-muted">{{ 'settings.locationText' | transloco }}</p>
        </lc-dialog-content>
        <lc-dialog-actions>
            <button lc-button="filled" type="button" (click)="ref.close()">{{ 'settings.close' | transloco }}</button>
        </lc-dialog-actions>
    `,
    styles: `
        p {
            margin: 0;
        }
    `,
})
export class SettingsDialog {
    protected readonly ref = inject(DialogRef);

    private readonly feedback = inject(FeedbackService);
    private readonly session = inject(SessionStore);

    protected readonly removeLocation = signal(!!this.session.me()?.removeLocation);

    protected async change(removeLocation: boolean) {
        this.removeLocation.set(removeLocation);

        if (!(await this.feedback.attempt(() => this.session.update({ removeLocation })))) {
            this.removeLocation.set(!removeLocation);
        }
    }
}
