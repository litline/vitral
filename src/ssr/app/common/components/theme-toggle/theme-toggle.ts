import { Component, inject } from '@angular/core';

import { TranslocoPipe } from '@jsverse/transloco';

import { LlIconButton } from '@litline/design/button';
import { LlTheme } from '@litline/design/core';
import { LlIcon } from '@litline/design/icon';
import { LlTooltip } from '@litline/design/tooltip';

/** Switches between the light and dark scheme. The choice is kept in the browser */
@Component({
    selector: 'app-theme-toggle',
    imports: [LlIcon, LlIconButton, LlTooltip, TranslocoPipe],
    template: `
        <button
            ll-icon-button="text"
            type="button"
            [llTooltip]="'header.theme' | transloco"
            [attr.aria-label]="'header.theme' | transloco"
            (click)="theme.toggle()"
        >
            <ll-icon>{{ theme.scheme() === 'dark' ? 'light_mode' : 'dark_mode' }}</ll-icon>
        </button>
    `,
})
export class ThemeToggle {
    protected readonly theme = inject(LlTheme);
}
