import { Component, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';

import { LL_TOOLBAR } from '@litline/design/toolbar';

import { AppWindow } from '../../services/app-window.service';
import { LivingLogo } from '../living-logo/living-logo';
import { WindowControls } from '../window-controls/window-controls';

/**
 * Top bar of every screen: brand, and on the right whatever the screen puts in it. In the app it is also the bar of the
 * window: it moves from any place of it that is not something to press
 */
@Component({
    selector: 'app-header',
    imports: [...LL_TOOLBAR, LivingLogo, RouterLink, WindowControls],
    template: `
        <ll-toolbar maxWidth="none">
            <a llToolbarBrand class="app-header__brand" routerLink="/"
                ><app-living-logo [size]="30" /> <span class="app-header__name">Vitral</span></a
            >
            <ng-content />
            @if (frame.ours()) {
                <app-window-controls />
            }
        </ll-toolbar>
    `,
    styleUrl: './app-header.scss',
    host: {
        '[attr.data-tauri-drag-region]': 'frame.ours() ? "deep" : null',
        '[class.app-header--window]': 'frame.ours()',
        '[class.app-header--wide]': 'wide()',
    },
})
export class AppHeader {
    /** What is inside takes a second line in phones */
    public readonly wide = input(false);

    protected readonly frame = inject(AppWindow);
}
