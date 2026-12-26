import { Component, inject } from '@angular/core';

import { TranslocoPipe } from '@jsverse/transloco';

import { LlIconButton } from '@litline/design/button';
import { LlIcon } from '@litline/design/icon';

import { AppWindow } from '../../services/app-window.service';

/** The buttons of the window, when it has no frame of the system */
@Component({
    selector: 'app-window-controls',
    imports: [LlIcon, LlIconButton, TranslocoPipe],
    template: `
        <button
            ll-icon-button="text"
            type="button"
            [attr.aria-label]="'window.minimize' | transloco"
            (click)="frame.minimize()"
        >
            <ll-icon [size]="18">minimize</ll-icon>
        </button>
        <button
            ll-icon-button="text"
            type="button"
            [attr.aria-label]="(frame.full() ? 'window.restore' : 'window.maximize') | transloco"
            (click)="frame.toggle()"
        >
            <ll-icon [size]="frame.full() ? 18 : 16">{{ frame.full() ? 'filter_none' : 'crop_square' }}</ll-icon>
        </button>
        <button
            ll-icon-button="text"
            type="button"
            [attr.aria-label]="'window.close' | transloco"
            (click)="frame.close()"
        >
            <ll-icon [size]="18">close</ll-icon>
        </button>
    `,
    styles: `
        :host {
            display: flex;
            margin-inline-start: 2px;
            padding-inline-start: 6px;
            border-inline-start: 1px solid var(--ll-seam);
        }
    `,
    host: { role: 'group', '[attr.aria-label]': "'Vitral'" },
})
export class WindowControls {
    protected readonly frame = inject(AppWindow);
}
