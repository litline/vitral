import { Component, effect, inject, input, signal } from '@angular/core';
import { Router, RouterOutlet } from '@angular/router';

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

import { TransfersStore } from '../transfers/transfers.store';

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

    constructor() {
        const router = inject(Router);
        const { given } = inject(TransfersStore);

        // What another application shares can arrive in any screen, and only the one of the files knows what to do
        effect(() => {
            if (given() && /^\/(tags|admin)/.test(router.url)) {
                void router.navigate(['/']);
            }
        });
    }

    protected enter() {
        this.waiting.set(isApp());
    }
}
