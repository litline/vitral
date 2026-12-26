import { DialogRef } from '@angular/cdk/dialog';
import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';

import { TranslocoPipe } from '@jsverse/transloco';

import { LcAlert } from '@xutyxd/lucernario/alert';
import { LcButton } from '@xutyxd/lucernario/button';
import { LC_HUES, LcHue, lcHueOf } from '@xutyxd/lucernario/core';
import { LC_DIALOG, LC_DIALOG_DATA } from '@xutyxd/lucernario/dialog';
import { LC_FORM_FIELD_DIRECTIVES } from '@xutyxd/lucernario/form-field';
import { LcInput } from '@xutyxd/lucernario/input';
import { LcTag, LcTagSet } from '@xutyxd/lucernario/tag';

import { Tag } from '@package';

import { errorKey } from '../../functions/error-key.function';
import { LibraryStore } from '../../library.store';

/** Name and color of a tag. A new one has the color of its name until another is chosen */
@Component({
    selector: 'app-tag-dialog',
    imports: [
        ...LC_DIALOG,
        ...LC_FORM_FIELD_DIRECTIVES,
        FormsModule,
        LcAlert,
        LcButton,
        LcInput,
        LcTag,
        LcTagSet,
        TranslocoPipe,
    ],
    template: `
        <form #form="ngForm" (ngSubmit)="save()">
            <lc-dialog-header>
                <h2 lcDialogTitle>{{ (tag ? 'tags.edit' : 'tags.new') | transloco }}</h2>
            </lc-dialog-header>
            <lc-dialog-content>
                @if (failure()) {
                    <lc-alert color="error" icon="error">{{ failure() | transloco }}</lc-alert>
                }
                <lc-form-field>
                    <lc-label>{{ 'files.name' | transloco }}</lc-label>
                    <input lcInput name="name" required maxlength="100" pattern=".*\\S.*" [(ngModel)]="name" />
                </lc-form-field>
                <lc-tag-set role="group" [attr.aria-label]="'tags.color' | transloco">
                    @for (one of hues; track one) {
                        <button lc-tag type="button" [hue]="one" [selected]="one === hue()" (click)="chosen.set(one)">
                            {{ 'tags.hues.' + one | transloco }}
                        </button>
                    }
                </lc-tag-set>
            </lc-dialog-content>
            <lc-dialog-actions>
                <button lc-button="text" type="button" (click)="ref.close()">{{ 'cancel' | transloco }}</button>
                <button lc-button="filled" type="submit" [disabled]="form.invalid || saving()">
                    {{ 'save' | transloco }}
                </button>
            </lc-dialog-actions>
        </form>
    `,
})
export class TagDialog {
    protected readonly ref = inject<DialogRef<void>>(DialogRef);
    protected readonly tag = inject<{ tag?: Tag }>(LC_DIALOG_DATA).tag;
    protected readonly hues = LC_HUES;
    protected readonly name = signal(this.tag?.name ?? '');
    protected readonly failure = signal('');
    protected readonly saving = signal(false);

    protected readonly chosen = signal<LcHue | undefined>(this.tag?.hue);
    protected readonly hue = computed(() => this.chosen() ?? lcHueOf(this.name()));

    private readonly library = inject(LibraryStore);

    protected async save() {
        this.saving.set(true);
        this.failure.set('');

        try {
            await (this.tag
                ? this.library.updateTag(this.tag.id, { name: this.name(), hue: this.hue() })
                : this.library.createTag(this.name(), this.hue()));
            this.ref.close();
        } catch (error) {
            this.failure.set(errorKey(error));
            this.saving.set(false);
        }
    }
}
