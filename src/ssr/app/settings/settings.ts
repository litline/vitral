import { afterNextRender, Component, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';

import { TranslocoPipe } from '@jsverse/transloco';

import { LlButton } from '@litline/design/button';
import { LL_BUTTON_TOGGLE } from '@litline/design/button-toggle';
import { LlTheme, LlThemeMode } from '@litline/design/core';
import { LlIcon } from '@litline/design/icon';
import { LlMeter } from '@litline/design/meter';
import { LlSlideToggle } from '@litline/design/slide-toggle';

import { LanguageSwitch } from '@common/components/language-switch/language-switch';
import { BytesPipe } from '@common/pipes/bytes.pipe';
import { APP_VERSION } from '@common/providers/app-version.provider';
import { FeedbackService } from '@common/services/feedback.service';
import { SessionStore } from '@common/stores/session.store';

import { isApp } from '../../../transfer/app/is-app.function';

import { TransfersStore } from '../transfers/transfers.store';

/** What each one chooses for itself. It is saved as soon as it changes */
@Component({
    selector: 'app-settings',
    imports: [
        ...LL_BUTTON_TOGGLE,
        BytesPipe,
        LanguageSwitch,
        LlButton,
        LlIcon,
        LlMeter,
        LlSlideToggle,
        RouterLink,
        TranslocoPipe,
    ],
    templateUrl: './settings.html',
    styleUrl: './settings.scss',
})
export class Settings {
    private readonly feedback = inject(FeedbackService);

    protected readonly session = inject(SessionStore);
    protected readonly theme = inject(LlTheme);
    protected readonly transfers = inject(TransfersStore);
    protected readonly version = inject(APP_VERSION);
    protected readonly app = isApp();
    protected readonly modes: LlThemeMode[] = ['system', 'light', 'dark'];
    protected readonly removeLocation = signal(!!this.session.me()?.removeLocation);

    constructor() {
        afterNextRender(() => {
            if (!this.app) {
                void this.transfers.askSettings();
            }
        });
    }

    protected async change(removeLocation: boolean) {
        this.removeLocation.set(removeLocation);

        if (!(await this.feedback.attempt(() => this.session.update({ removeLocation })))) {
            this.removeLocation.set(!removeLocation);
        }
    }
}
