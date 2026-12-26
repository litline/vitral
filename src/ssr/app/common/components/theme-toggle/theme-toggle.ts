import { Component, inject } from '@angular/core';

import { TranslocoPipe } from '@jsverse/transloco';

import { LcIconButton } from '@xutyxd/lucernario/button';
import { LcTheme } from '@xutyxd/lucernario/core';
import { LcIcon } from '@xutyxd/lucernario/icon';
import { LcTooltip } from '@xutyxd/lucernario/tooltip';

/** Switches between the light and dark scheme. The choice is kept in the browser */
@Component({
    selector: 'app-theme-toggle',
    imports: [LcIcon, LcIconButton, LcTooltip, TranslocoPipe],
    template: `
        <button
            lc-icon-button="text"
            size="sm"
            type="button"
            [lcTooltip]="'header.theme' | transloco"
            [attr.aria-label]="'header.theme' | transloco"
            (click)="theme.toggle()"
        >
            <lc-icon>{{ theme.scheme() === 'dark' ? 'light_mode' : 'dark_mode' }}</lc-icon>
        </button>
    `,
})
export class ThemeToggle {
    protected readonly theme = inject(LcTheme);
}
