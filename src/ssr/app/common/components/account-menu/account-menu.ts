import { Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';

import { TranslocoPipe } from '@jsverse/transloco';

import { LcIconButton } from '@xutyxd/lucernario/button';
import { LcDivider } from '@xutyxd/lucernario/divider';
import { LcIcon } from '@xutyxd/lucernario/icon';
import { LC_MENU } from '@xutyxd/lucernario/menu';

import { SessionStore } from '../../stores/session.store';

/** Who has entered, and what it can do besides its files */
@Component({
    selector: 'app-account-menu',
    imports: [...LC_MENU, LcDivider, LcIcon, LcIconButton, RouterLink, TranslocoPipe],
    template: `
        @if (session.me(); as me) {
            <button
                lc-icon-button="text"
                type="button"
                [attr.aria-label]="'account.menu' | transloco"
                [lcMenuTriggerFor]="menu"
            >
                <lc-icon>account_circle</lc-icon>
            </button>
            <!-- With a form, because only a POST of our own page can close the session -->
            <form #logout method="post" action="/auth/logout" hidden></form>
            <ng-template #menu>
                <lc-menu>
                    <div lcMenuHeader>{{ me.name }}</div>
                    @if (me.authUrl) {
                        <a lc-menu-item [href]="me.authUrl"><lc-icon>person</lc-icon> {{ 'account.profile' | transloco }}</a>
                    }
                    @if (me.permissions.configure) {
                        <a lc-menu-item routerLink="/admin"><lc-icon>tune</lc-icon> {{ 'account.admin' | transloco }}</a>
                    }
                    <lc-divider />
                    <button lc-menu-item type="button" (triggered)="logout.submit()">
                        <lc-icon>logout</lc-icon> {{ 'account.logout' | transloco }}
                    </button>
                </lc-menu>
            </ng-template>
        }
    `,
})
export class AccountMenu {
    protected readonly session = inject(SessionStore);
}
