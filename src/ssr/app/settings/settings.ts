import { DOCUMENT } from '@angular/common';
import { afterNextRender, Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';

import { TranslocoPipe } from '@jsverse/transloco';

import { LlAlert } from '@litline/design/alert';
import { LlButton } from '@litline/design/button';
import { LL_BUTTON_TOGGLE } from '@litline/design/button-toggle';
import { LlTheme, LlThemeMode } from '@litline/design/core';
import { LlIcon } from '@litline/design/icon';
import { LlMeter } from '@litline/design/meter';
import { LlSlideToggle } from '@litline/design/slide-toggle';

import { CommonTokens } from '@common/common.tokens';
import { GetApp } from '@common/components/get-app/get-app';
import { LanguageSwitch } from '@common/components/language-switch/language-switch';
import { BytesPipe } from '@common/pipes/bytes.pipe';
import { FeedbackService } from '@common/services/feedback.service';
import { InstallersStore } from '@common/stores/installers.store';
import { SessionStore } from '@common/stores/session.store';

import { version } from '../../../../package.json';

import { appVersion } from '../../../transfer/app/app-version.function';
import { isApp } from '../../../transfer/app/is-app.function';

/** What each one chooses for itself. It is saved as soon as it changes */
@Component({
    selector: 'app-settings',
    imports: [
        ...LL_BUTTON_TOGGLE,
        BytesPipe,
        GetApp,
        LanguageSwitch,
        LlAlert,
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
    private readonly api = inject(CommonTokens.API);
    private readonly document = inject(DOCUMENT);
    private readonly feedback = inject(FeedbackService);

    protected readonly installers = inject(InstallersStore);
    protected readonly session = inject(SessionStore);
    protected readonly theme = inject(LlTheme);
    protected readonly app = isApp();
    protected readonly modes: LlThemeMode[] = ['system', 'light', 'dark'];
    protected readonly removeLocation = signal(!!this.session.me()?.removeLocation);
    /** The one of this page, which was written in it when it was built: the server may have another one by now */
    protected readonly version = version;
    /** Empty when it does not say it, and nothing when it does not answer */
    protected readonly server = signal<string | undefined>('');
    /** Only in the app */
    protected readonly installed = signal<string | undefined>(undefined);
    protected readonly old = computed(() => !!this.server() && this.server() !== version);

    constructor() {
        afterNextRender(() => {
            void this.api.healthCheck().then(
                ({ version = '' }) => this.server.set(version),
                () => this.server.set(undefined),
            );
            void appVersion().then((version) => this.installed.set(version));
        });
    }

    protected reload() {
        this.document.defaultView!.location.reload();
    }

    protected async change(removeLocation: boolean) {
        this.removeLocation.set(removeLocation);

        if (!(await this.feedback.attempt(() => this.session.update({ removeLocation })))) {
            this.removeLocation.set(!removeLocation);
        }
    }
}
