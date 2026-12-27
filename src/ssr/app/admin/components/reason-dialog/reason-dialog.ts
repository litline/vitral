import { DialogRef } from '@angular/cdk/dialog';
import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';

import { TranslocoPipe } from '@jsverse/transloco';

import { LlButton } from '@litline/design/button';
import { LL_DIALOG, LL_DIALOG_DATA } from '@litline/design/dialog';
import { LL_FORM_FIELD_DIRECTIVES } from '@litline/design/form-field';
import { LlInput } from '@litline/design/input';

export interface IReasonDialogData {
    /** Texts `title`, `text` and `confirm` */
    key: string;
    params: Record<string, string | number>;
}

/** Before closing links for ever. It closes with the reason, that can be empty: their owner reads it */
@Component({
    selector: 'app-reason-dialog',
    imports: [...LL_DIALOG, ...LL_FORM_FIELD_DIRECTIVES, FormsModule, LlButton, LlInput, TranslocoPipe],
    template: `
        <form (ngSubmit)="ref.close(reason().trim())">
            <ll-dialog-header
                ><h2 llDialogTitle>{{ data.key + '.title' | transloco }}</h2></ll-dialog-header
            >
            <ll-dialog-content>
                <p class="ll-body-md vitral-break">{{ data.key + '.text' | transloco: data.params }}</p>
                <ll-form-field>
                    <ll-label>{{ 'admin.links.reason' | transloco }}</ll-label>
                    <textarea llInput name="reason" rows="3" maxlength="2000" [(ngModel)]="reason"></textarea>
                    <ll-hint>{{ 'admin.links.reasonHint' | transloco }}</ll-hint>
                </ll-form-field>
            </ll-dialog-content>
            <ll-dialog-actions>
                <button ll-button="text" type="button" (click)="ref.close()">{{ 'cancel' | transloco }}</button>
                <button ll-button="filled" type="submit" color="error">{{ data.key + '.confirm' | transloco }}</button>
            </ll-dialog-actions>
        </form>
    `,
    styles: `
        p {
            margin: 0;
        }
    `,
})
export class ReasonDialog {
    protected readonly ref = inject<DialogRef<string>>(DialogRef);
    protected readonly data = inject<IReasonDialogData>(LL_DIALOG_DATA);
    protected readonly reason = signal('');
}
