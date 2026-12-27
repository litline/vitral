import { DialogRef } from '@angular/cdk/dialog';
import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';

import { TranslocoPipe } from '@jsverse/transloco';

import { LlButton } from '@litline/design/button';
import { LL_DIALOG, LL_DIALOG_DATA } from '@litline/design/dialog';
import { LL_FORM_FIELD_DIRECTIVES } from '@litline/design/form-field';
import { LlInput } from '@litline/design/input';

import { Claim, ClaimDecision } from '@package';

/** Asks for the reason of a decision, which can not be changed. It closes with the decision */
@Component({
    selector: 'app-decision-dialog',
    imports: [...LL_DIALOG, ...LL_FORM_FIELD_DIRECTIVES, FormsModule, LlButton, LlInput, TranslocoPipe],
    template: `
        @let key = data.accept ? 'claims.accept' : 'claims.reject';
        <form (ngSubmit)="ref.close({ accept: data.accept, answer: answer().trim() })">
            <ll-dialog-header
                ><h2 llDialogTitle>{{ key + '.title' | transloco }}</h2></ll-dialog-header
            >
            <ll-dialog-content>
                <p class="ll-body-md vitral-break">{{ key + '.text' | transloco: { name: data.claim.share.title } }}</p>
                <ll-form-field>
                    <ll-label>{{ 'claims.answer' | transloco }}</ll-label>
                    <textarea llInput name="answer" rows="3" required maxlength="2000" [(ngModel)]="answer"></textarea>
                    <ll-hint>{{ key + '.hint' | transloco }}</ll-hint>
                </ll-form-field>
            </ll-dialog-content>
            <ll-dialog-actions>
                <button ll-button="text" type="button" (click)="ref.close()">{{ 'cancel' | transloco }}</button>
                <button
                    ll-button="filled"
                    type="submit"
                    [color]="data.accept ? 'error' : null"
                    [disabled]="!answer().trim()"
                >
                    {{ key + '.confirm' | transloco }}
                </button>
            </ll-dialog-actions>
        </form>
    `,
    styles: `
        p {
            margin: 0;
        }
    `,
})
export class DecisionDialog {
    protected readonly ref = inject<DialogRef<ClaimDecision>>(DialogRef);
    protected readonly data = inject<{ claim: Claim; accept: boolean }>(LL_DIALOG_DATA);
    protected readonly answer = signal('');
}
