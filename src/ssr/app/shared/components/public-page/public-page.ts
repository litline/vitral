import { Component } from '@angular/core';

import { LlToolbarSpacer } from '@litline/design/toolbar';

import { AppHeader } from '@common/components/app-header/app-header';
import { LanguageSwitch } from '@common/components/language-switch/language-switch';
import { ThemeToggle } from '@common/components/theme-toggle/theme-toggle';

/** Around the screens of whoever has no account: no menu, only one column and what is at its foot */
@Component({
    selector: 'app-public-page',
    imports: [AppHeader, LanguageSwitch, LlToolbarSpacer, ThemeToggle],
    template: `
        <app-header>
            <span llToolbarSpacer></span>
            <app-language-switch />
            <app-theme-toggle />
        </app-header>
        <main class="vitral-main public-page__main"><ng-content /></main>
        <footer class="public-page__foot"><ng-content select="[foot]" /></footer>
    `,
    styles: `
        :host {
            display: flex;
            flex-direction: column;
            min-height: 100dvh;
        }

        .public-page__main {
            flex: 1;
        }

        .public-page__main,
        .public-page__foot {
            box-sizing: border-box;
            width: 100%;
            max-width: 860px;
            margin-inline: auto;
        }

        .public-page__foot {
            padding: var(--ll-space-md) var(--ll-space-xl) var(--ll-space-lg);

            @media (max-width: 767px) {
                padding-inline: var(--ll-space-md);
            }
        }
    `,
})
export class PublicPage {}
