import { Component, ElementRef, inject, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';

import { TranslocoPipe } from '@jsverse/transloco';

import { LlSpark } from '@litline/design/badge';
import { LlIconButton } from '@litline/design/button';
import { LlDialog } from '@litline/design/dialog';
import { LlDivider } from '@litline/design/divider';
import { LlIcon } from '@litline/design/icon';
import { LL_MENU } from '@litline/design/menu';

import { isApp } from '../../../../../transfer/app/is-app.function';

import { LEAVING } from '../../leaving.token';
import { InstallersStore } from '../../stores/installers.store';
import { SessionStore } from '../../stores/session.store';

import { GetAppDialog } from '../get-app/get-app-dialog';

const PATIENCE = 3000;

/** Who has entered, and what it can do besides its files */
@Component({
    selector: 'app-account-menu',
    imports: [...LL_MENU, LlDivider, LlIcon, LlIconButton, LlSpark, RouterLink, TranslocoPipe],
    template: `
        @if (session.me(); as me) {
            <button
                ll-icon-button="text"
                type="button"
                [attr.aria-label]="'account.menu' | transloco"
                [llMenuTriggerFor]="menu"
            >
                <ll-icon>account_circle</ll-icon>
                @if (me.pendingClaims) {
                    <ll-spark class="account-menu__spark" color="warning" />
                }
            </button>
            <!-- With a form, because only a POST of our own page can close the session -->
            <form #logout method="post" action="/auth/logout" hidden></form>
            <ng-template #menu>
                <ll-menu>
                    <div llMenuHeader>{{ me.name }}</div>
                    @if (me.authUrl) {
                        <a ll-menu-item [href]="me.authUrl"><ll-icon>person</ll-icon> {{ 'account.profile' | transloco }}</a>
                    }
                    @if (me.permissions.use) {
                        <a ll-menu-item routerLink="/settings"
                            ><ll-icon>settings</ll-icon> {{ 'account.settings' | transloco }}</a
                        >
                    }
                    @if (!app && installers.all().length) {
                        <button ll-menu-item type="button" (triggered)="getApp()">
                            <ll-icon>download</ll-icon> {{ 'installers.get' | transloco }}
                        </button>
                    }
                    @if (me.permissions.configure) {
                        <a ll-menu-item routerLink="/admin"><ll-icon>tune</ll-icon> {{ 'account.admin' | transloco }}
                            @if (me.pendingClaims; as count) {
                                <span class="account-menu__claims ll-tabular"
                                    ><ll-spark color="warning" /> {{ count }}
                                    <span class="vitral-hidden">{{ 'account.claims' | transloco }}</span></span
                                >
                            }</a
                        >
                    }
                    <ll-divider />
                    <button ll-menu-item type="button" (triggered)="leave()">
                        <ll-icon>logout</ll-icon> {{ 'account.logout' | transloco }}
                    </button>
                </ll-menu>
            </ng-template>
        }
    `,
    styles: `
        [ll-icon-button] {
            position: relative;
        }

        /* Something waits inside. The menu says what */
        .account-menu__spark {
            position: absolute;
            top: 6px;
            inset-inline-end: 6px;
        }

        .account-menu__claims {
            display: inline-flex;
            align-items: center;
            gap: 6px;
            margin-inline-start: 10px;
        }
    `,
})
export class AccountMenu {
    protected readonly app = isApp();
    protected readonly installers = inject(InstallersStore);
    protected readonly session = inject(SessionStore);

    private readonly dialog = inject(LlDialog);
    private readonly leaving = inject(LEAVING);
    private readonly form = viewChild<ElementRef<HTMLFormElement>>('logout');

    /** To choose: the one of this device is not always the one that is wanted */
    protected getApp() {
        this.dialog.open(GetAppDialog);
    }

    /** What this browser has of the user goes away with the session */
    protected async leave() {
        await Promise.race([
            this.leaving().catch(() => {}),
            // It is not a reason to stay
            new Promise((resolve) => setTimeout(resolve, PATIENCE)),
        ]);

        const form = this.form()?.nativeElement;

        if (form && this.app) {
            form.action = '/auth/logout?app=true';
        }

        form?.submit();
    }
}
