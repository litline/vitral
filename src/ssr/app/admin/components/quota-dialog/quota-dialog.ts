import { DialogRef } from '@angular/cdk/dialog';
import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';

import { TranslocoPipe } from '@jsverse/transloco';

import { LlButton } from '@litline/design/button';
import { LL_DIALOG_DATA, LL_DIALOG } from '@litline/design/dialog';
import { LL_FORM_FIELD_DIRECTIVES } from '@litline/design/form-field';
import { LlInput } from '@litline/design/input';

import { Person } from '@package';

import { BytesPipe } from '@common/pipes/bytes.pipe';

const GB = 1e9;

/** Space of someone. It closes with the bytes, or `null` for the default ones */
@Component({
    selector: 'app-quota-dialog',
    imports: [...LL_DIALOG, ...LL_FORM_FIELD_DIRECTIVES, BytesPipe, FormsModule, LlButton, LlInput, TranslocoPipe],
    template: `
        <form #form="ngForm" (ngSubmit)="ref.close(bytes())">
            <ll-dialog-header
                ><h2 llDialogTitle>{{ 'admin.quota.title' | transloco: { name: data.person.name } }}</h2></ll-dialog-header
            >
            <ll-dialog-content>
                <ll-form-field>
                    <ll-label>{{ 'admin.quota.label' | transloco }}</ll-label>
                    <input llInput type="number" name="quota" min="0" step="any" required [(ngModel)]="quota" />
                    <span llSuffix>GB</span>
                    <ll-hint>{{ 'admin.quota.hint' | transloco }}</ll-hint>
                </ll-form-field>
            </ll-dialog-content>
            <ll-dialog-actions>
                <button ll-button="text" type="button" (click)="ref.close(null)">
                    {{ 'admin.quota.default' | transloco: { size: data.defaultQuota | bytes } }}
                </button>
                <button ll-button="filled" type="submit" [disabled]="form.invalid">
                    {{ 'admin.quota.save' | transloco }}
                </button>
            </ll-dialog-actions>
        </form>
    `,
})
export class QuotaDialog {
    protected readonly ref = inject<DialogRef<number | null>>(DialogRef);
    protected readonly data = inject<{ person: Person; defaultQuota: number }>(LL_DIALOG_DATA);
    protected readonly quota = signal<number | null>((this.data.person.quota ?? this.data.defaultQuota) / GB);

    protected bytes() {
        return Math.round(this.quota()! * GB);
    }
}
