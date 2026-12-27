import { DialogRef } from '@angular/cdk/dialog';
import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';

import { TranslocoPipe } from '@jsverse/transloco';

import { LlAlert } from '@litline/design/alert';
import { LlButton } from '@litline/design/button';
import { LL_HUES } from '@litline/design/core';
import { LL_DIALOG, LL_DIALOG_DATA } from '@litline/design/dialog';
import { LL_FORM_FIELD_DIRECTIVES } from '@litline/design/form-field';
import { LlInput } from '@litline/design/input';
import { LlTag, LlTagSet } from '@litline/design/tag';

import { errorKey } from '../../functions/error-key.function';
import { IColoredTag, LibraryStore } from '../../library.store';

/** Name and color of a tag. It has the one of its folder until another is chosen */
@Component({
    selector: 'app-tag-dialog',
    imports: [
        ...LL_DIALOG,
        ...LL_FORM_FIELD_DIRECTIVES,
        FormsModule,
        LlAlert,
        LlButton,
        LlInput,
        LlTag,
        LlTagSet,
        TranslocoPipe,
    ],
    template: `
        <form #form="ngForm" (ngSubmit)="save()">
            <ll-dialog-header>
                <h2 llDialogTitle>{{ (tag ? 'tags.edit' : 'tags.new') | transloco }}</h2>
            </ll-dialog-header>
            <ll-dialog-content>
                @if (failure()) {
                    <ll-alert color="error" icon="error">{{ failure() | transloco }}</ll-alert>
                }
                <ll-form-field>
                    <ll-label>{{ 'files.name' | transloco }}</ll-label>
                    <input llInput name="name" required maxlength="100" pattern=".*\\S.*" [(ngModel)]="name" />
                </ll-form-field>
                <ll-tag-set role="group" [attr.aria-label]="'tags.color' | transloco">
                    <button ll-tag type="button" hue="gray" [selected]="!chosen()" (click)="chosen.set(undefined)">
                        {{ 'tags.hues.auto' | transloco }}
                    </button>
                    @for (one of hues; track one) {
                        <button ll-tag type="button" [hue]="one" [selected]="one === chosen()" (click)="chosen.set(one)">
                            {{ 'tags.hues.' + one | transloco }}
                        </button>
                    }
                </ll-tag-set>
                @if (!chosen()) {
                    <p class="ll-caption vitral-muted tag-dialog__auto">{{ 'tags.auto' | transloco }}</p>
                }
            </ll-dialog-content>
            <ll-dialog-actions>
                <button ll-button="text" type="button" (click)="ref.close()">{{ 'cancel' | transloco }}</button>
                <button ll-button="filled" type="submit" [disabled]="form.invalid || saving()">
                    {{ 'save' | transloco }}
                </button>
            </ll-dialog-actions>
        </form>
    `,
    styles: `
        .tag-dialog__auto {
            margin: 0;
        }
    `,
})
export class TagDialog {
    protected readonly ref = inject<DialogRef<void>>(DialogRef);
    protected readonly tag = inject<{ tag?: IColoredTag }>(LL_DIALOG_DATA).tag;
    protected readonly hues = LL_HUES;
    protected readonly name = signal(this.tag?.name ?? '');
    protected readonly failure = signal('');
    protected readonly saving = signal(false);

    protected readonly chosen = signal(this.tag?.chosen);

    private readonly library = inject(LibraryStore);

    protected async save() {
        this.saving.set(true);
        this.failure.set('');

        try {
            await (this.tag
                ? this.library.updateTag(this.tag.id, { name: this.name(), hue: this.chosen() ?? null })
                : this.library.createTag(this.name(), this.chosen()));
            this.ref.close();
        } catch (error) {
            this.failure.set(errorKey(error));
            this.saving.set(false);
        }
    }
}
