import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';

import { LcSheets } from '@xutyxd/lucernario/folder';
import { LC_TOOLBAR } from '@xutyxd/lucernario/toolbar';

/** Top bar of every screen: brand, and on the right whatever the screen puts in it */
@Component({
    selector: 'app-header',
    imports: [...LC_TOOLBAR, LcSheets, RouterLink],
    template: `
        <lc-toolbar maxWidth="1440px">
            <a lcToolbarBrand class="app-header__brand" routerLink="/"
                ><lc-sheets size="sm" [all]="[['water'], ['honey']]" /> Vitral</a
            >
            <span lcToolbarSpacer></span>
            <ng-content />
        </lc-toolbar>
    `,
    styles: `
        .app-header__brand {
            color: inherit;
            text-decoration: none;
            white-space: nowrap;
        }
    `,
})
export class AppHeader {}
