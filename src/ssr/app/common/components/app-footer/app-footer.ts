import { Component, inject } from '@angular/core';

import { LC_TOOLBAR } from '@xutyxd/lucernario/toolbar';

import { APP_VERSION } from '../../providers/app-version.provider';
import { LanguageSwitch } from '../language-switch/language-switch';
import { ThemeToggle } from '../theme-toggle/theme-toggle';

/** Bottom of every screen: the version that runs, language and scheme */
@Component({
    selector: 'app-footer',
    imports: [...LC_TOOLBAR, LanguageSwitch, ThemeToggle],
    template: `
        <lc-toolbar position="bottom" maxWidth="1440px">
            <span class="lc-caption vitral-muted">Vitral @if (version(); as version) { {{ version }} }</span>
            <span lcToolbarSpacer></span>
            <app-language-switch />
            <app-theme-toggle />
        </lc-toolbar>
    `,
})
export class AppFooter {
    protected readonly version = inject(APP_VERSION);
}
