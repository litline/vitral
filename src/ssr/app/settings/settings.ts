import { Component, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';

import { TranslocoPipe } from '@jsverse/transloco';

import { LlButton } from '@litline/design/button';
import { LL_BUTTON_TOGGLE } from '@litline/design/button-toggle';
import { LlTheme, LlThemeMode } from '@litline/design/core';
import { LlIcon } from '@litline/design/icon';
import { LlMeter } from '@litline/design/meter';
import { LlSlideToggle } from '@litline/design/slide-toggle';

import { GetApp } from '@common/components/get-app/get-app';
import { LanguageSwitch } from '@common/components/language-switch/language-switch';
import { BytesPipe } from '@common/pipes/bytes.pipe';
import { APP_VERSION } from '@common/providers/app-version.provider';
import { FeedbackService } from '@common/services/feedback.service';
import { InstallersStore } from '@common/stores/installers.store';
import { SessionStore } from '@common/stores/session.store';

import { isApp } from '../../../transfer/app/is-app.function';

/** What each one chooses for itself. It is saved as soon as it changes */
@Component({
    selector: 'app-settings',
    imports: [
        ...LL_BUTTON_TOGGLE,
        BytesPipe,
        GetApp,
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

    protected readonly installers = inject(InstallersStore);
    protected readonly session = inject(SessionStore);
    protected readonly theme = inject(LlTheme);
    protected readonly version = inject(APP_VERSION);
    protected readonly app = isApp();
    protected readonly modes: LlThemeMode[] = ['system', 'light', 'dark'];
    protected readonly removeLocation = signal(!!this.session.me()?.removeLocation);

    protected async change(removeLocation: boolean) {
        this.removeLocation.set(removeLocation);

        if (!(await this.feedback.attempt(() => this.session.update({ removeLocation })))) {
            this.removeLocation.set(!removeLocation);
        }
    }
}
