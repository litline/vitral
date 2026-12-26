import { DialogRef } from '@angular/cdk/dialog';
import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';

import { TranslocoPipe } from '@jsverse/transloco';

import { LcButton } from '@xutyxd/lucernario/button';
import { LC_DIALOG_DATA, LC_DIALOG } from '@xutyxd/lucernario/dialog';
import { LC_FORM_FIELD_DIRECTIVES } from '@xutyxd/lucernario/form-field';
import { LcInput } from '@xutyxd/lucernario/input';

import { Person } from '@package';

import { BytesPipe } from '@common/pipes/bytes.pipe';

const GB = 1e9;

/** Space of someone. It closes with the bytes, or `null` for the default ones */
@Component({
    selector: 'app-quota-dialog',
    imports: [...LC_DIALOG, ...LC_FORM_FIELD_DIRECTIVES, BytesPipe, FormsModule, LcButton, LcInput, TranslocoPipe],
    template: `
        <form #form="ngForm" (ngSubmit)="ref.close(bytes())">
            <lc-dialog-header
                ><h2 lcDialogTitle>{{ 'admin.quota.title' | transloco: { name: data.person.name } }}</h2></lc-dialog-header
            >
            <lc-dialog-content>
                <lc-form-field>
                    <lc-label>{{ 'admin.quota.label' | transloco }}</lc-label>
                    <input lcInput type="number" name="quota" min="0" step="any" required [(ngModel)]="quota" />
                    <span lcSuffix>GB</span>
                    <lc-hint>{{ 'admin.quota.hint' | transloco }}</lc-hint>
                </lc-form-field>
            </lc-dialog-content>
            <lc-dialog-actions>
                <button lc-button="text" type="button" (click)="ref.close(null)">
                    {{ 'admin.quota.default' | transloco: { size: data.defaultQuota | bytes } }}
                </button>
                <button lc-button="filled" type="submit" [disabled]="form.invalid">
                    {{ 'admin.quota.save' | transloco }}
                </button>
            </lc-dialog-actions>
        </form>
    `,
})
export class QuotaDialog {
    protected readonly ref = inject<DialogRef<number | null>>(DialogRef);
    protected readonly data = inject<{ person: Person; defaultQuota: number }>(LC_DIALOG_DATA);
    protected readonly quota = signal<number | null>((this.data.person.quota ?? this.data.defaultQuota) / GB);

    protected bytes() {
        return Math.round(this.quota()! * GB);
    }
}
