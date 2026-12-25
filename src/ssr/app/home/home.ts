import { Component } from '@angular/core';

import { TranslocoPipe } from '@jsverse/transloco';

import { AppFooter } from '@common/components/app-footer/app-footer';
import { AppHeader } from '@common/components/app-header/app-header';

/** First screen, until there are files to show */
@Component({
    selector: 'app-home',
    imports: [AppFooter, AppHeader, TranslocoPipe],
    template: `
        <div class="vitral-page">
            <app-header system="SYS.01 // FILES" />
            <main class="vitral-main">
                <h1 class="s84-headline-lg vitral-title">Vitral</h1>
                <p class="s84-body-md vitral-muted">{{ 'home.text' | transloco }}</p>
            </main>
            <app-footer />
        </div>
    `,
})
export class Home {}
