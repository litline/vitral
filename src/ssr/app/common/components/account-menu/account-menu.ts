import { Component, ElementRef, inject, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';

import { TranslocoPipe } from '@jsverse/transloco';

import { LcIconButton } from '@xutyxd/lucernario/button';
import { LcDialog } from '@xutyxd/lucernario/dialog';
import { LcDivider } from '@xutyxd/lucernario/divider';
import { LcIcon } from '@xutyxd/lucernario/icon';
import { LC_MENU } from '@xutyxd/lucernario/menu';

import { isApp } from '../../../../../transfer/app/is-app.function';

import { LEAVING } from '../../leaving.token';
import { SessionStore } from '../../stores/session.store';
import { SettingsDialog } from '../settings-dialog/settings-dialog';

const PATIENCE = 3000;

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
                    @if (me.permissions.use) {
                        <button lc-menu-item type="button" (triggered)="settings()">
                            <lc-icon>settings</lc-icon> {{ 'account.settings' | transloco }}
                        </button>
                    }
                    @if (me.permissions.configure) {
                        <a lc-menu-item routerLink="/admin"><lc-icon>tune</lc-icon> {{ 'account.admin' | transloco }}</a>
                    }
                    <lc-divider />
                    <button lc-menu-item type="button" (triggered)="leave()">
                        <lc-icon>logout</lc-icon> {{ 'account.logout' | transloco }}
                    </button>
                </lc-menu>
            </ng-template>
        }
    `,
})
export class AccountMenu {
    protected readonly session = inject(SessionStore);

    private readonly dialog = inject(LcDialog);
    private readonly leaving = inject(LEAVING);
    private readonly form = viewChild<ElementRef<HTMLFormElement>>('logout');

    protected settings() {
        this.dialog.open(SettingsDialog);
    }

    /** What this browser has of the user goes away with the session */
    protected async leave() {
        await Promise.race([
            this.leaving().catch(() => {}),
            // It is not a reason to stay
            new Promise((resolve) => setTimeout(resolve, PATIENCE)),
        ]);

        const form = this.form()?.nativeElement;

        if (form && isApp()) {
            form.action = '/auth/logout?app=true';
        }

        form?.submit();
    }
}
