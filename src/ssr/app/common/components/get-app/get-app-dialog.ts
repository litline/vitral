import { Component } from '@angular/core';

import { TranslocoPipe } from '@jsverse/transloco';

import { LL_DIALOG } from '@litline/design/dialog';

import { GetApp } from './get-app';

/** All the installers, from the menu of the account */
@Component({
    selector: 'app-get-app-dialog',
    imports: [...LL_DIALOG, GetApp, TranslocoPipe],
    template: `
        <ll-dialog-header
            ><h2 llDialogTitle>{{ 'installers.title' | transloco }}</h2></ll-dialog-header
        >
        <ll-dialog-content>
            <p class="ll-body-md vitral-muted">{{ 'installers.text' | transloco }}</p>
            <app-get-app />
        </ll-dialog-content>
    `,
    styles: `
        p {
            margin: 0 0 20px;
        }
    `,
})
export class GetAppDialog {}
