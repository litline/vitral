import { Component, computed, input, model } from '@angular/core';
import { FormsModule } from '@angular/forms';

import { TranslocoPipe } from '@jsverse/transloco';

import { LL_FORM_FIELD_DIRECTIVES } from '@litline/design/form-field';
import { LlInput } from '@litline/design/input';

import { Limits } from '@package';

import { BytesPipe } from '@common/pipes/bytes.pipe';

const GB = 1e9;
const FIELDS = [
    { name: 'quota', unit: GB },
    { name: 'maxFile', unit: GB },
    { name: 'maxLinks', unit: 1 },
] as const;

/** Limits that can be left empty: then the next one that says something counts */
@Component({
    selector: 'app-limits-fields',
    imports: [...LL_FORM_FIELD_DIRECTIVES, BytesPipe, FormsModule, LlInput, TranslocoPipe],
    template: `
        @for (field of fields; track field.name) {
            <ll-form-field>
                <ll-label>{{ 'admin.limits.' + field.name | transloco }}</ll-label>
                <input
                    llInput
                    type="number"
                    min="0"
                    [attr.name]="field.name"
                    [step]="field.unit === 1 ? 1 : 'any'"
                    [placeholder]="'admin.limits.empty' | transloco"
                    [disabled]="disabled()"
                    [ngModelOptions]="{ standalone: true }"
                    [ngModel]="shown()[field.name]"
                    (ngModelChange)="write(field.name, field.unit, $event)"
                />
                @if (field.unit !== 1) {
                    <span llSuffix>GB</span>
                }
                <ll-hint>
                    @let next = inherited()[field.name];
                    @if (next === undefined) {
                        {{ 'admin.limits.next' | transloco }}
                    } @else if (next === null) {
                        {{ 'admin.limits.without' | transloco }}
                    } @else {
                        {{ 'admin.limits.inherited' | transloco: { value: field.unit === 1 ? next : (next | bytes) } }}
                    }
                </ll-hint>
            </ll-form-field>
        }
    `,
    styles: `
        :host {
            display: grid;
            grid-template-columns: repeat(auto-fit, minmax(min(100%, 150px), 1fr));
            align-items: start;
            gap: 14px;
        }
    `,
})
export class LimitsFields {
    public readonly limits = model.required<Limits>();
    /** What counts when it is empty. Missing: nobody knows it here */
    public readonly inherited = input<Partial<Limits>>({});
    public readonly disabled = input(false);

    /** Vitral keeps whole bytes and links */
    public readonly valid = computed(() =>
        Object.values(this.limits()).every((limit) => limit === null || (Number.isSafeInteger(limit) && limit >= 0)),
    );

    protected readonly fields = FIELDS;
    protected readonly shown = computed(() => {
        const { quota, maxFile, maxLinks } = this.limits();

        return { quota: quota === null ? null : quota / GB, maxFile: maxFile === null ? null : maxFile / GB, maxLinks };
    });

    protected write(name: keyof Limits, unit: number, value: number | null) {
        const limit = value === null ? null : unit === 1 ? value : Math.round(value * unit);

        this.limits.update((limits) => ({ ...limits, [name]: limit }));
    }
}
