import { Component, inject, input, signal } from '@angular/core';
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

import { isApp } from '../../../transfer/app/is-app.function';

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
    /** The app opens the browser of the user, and enters by itself when it ends there */
    protected readonly waiting = signal(false);

    protected enter() {
        this.waiting.set(isApp());
    }
}
