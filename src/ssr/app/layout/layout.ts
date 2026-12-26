import { Component, inject, input } from '@angular/core';
import { RouterOutlet } from '@angular/router';

import { TranslocoPipe } from '@jsverse/transloco';

import { LcAlert } from '@xutyxd/lucernario/alert';
import { LcButton } from '@xutyxd/lucernario/button';
import { LcSheets } from '@xutyxd/lucernario/folder';
import { LcIcon } from '@xutyxd/lucernario/icon';

import { AccountMenu } from '@common/components/account-menu/account-menu';
import { AppFooter } from '@common/components/app-footer/app-footer';
import { AppHeader } from '@common/components/app-header/app-header';
import { SessionStore } from '@common/stores/session.store';

/** Around every screen. Whoever can not enter sees why, instead of the screen */
@Component({
    selector: 'app-layout',
    imports: [
        AccountMenu,
        AppFooter,
        AppHeader,
        LcAlert,
        LcButton,
        LcIcon,
        LcSheets,
        RouterOutlet,
        TranslocoPipe,
    ],
    templateUrl: './layout.html',
    styleUrl: './layout.scss',
})
export class Layout {
    /** `?login=failed`, when the server could not finish the login */
    public readonly login = input<string>();

    protected readonly session = inject(SessionStore);
}
