import { Component, inject, output, signal } from '@angular/core';

import { TranslocoPipe } from '@jsverse/transloco';

import { LC_AUTOCOMPLETE } from '@xutyxd/lucernario/autocomplete';
import { LcOption } from '@xutyxd/lucernario/core';
import { LC_FORM_FIELD_DIRECTIVES } from '@xutyxd/lucernario/form-field';
import { LcIcon } from '@xutyxd/lucernario/icon';
import { LcInput } from '@xutyxd/lucernario/input';

import { AdminStore } from '../../admin.store';

const DELAY = 300;

/** Looks for an account of Bia, also of who has never entered in Vitral */
@Component({
    selector: 'app-person-picker',
    imports: [...LC_AUTOCOMPLETE, ...LC_FORM_FIELD_DIRECTIVES, LcIcon, LcInput, LcOption, TranslocoPipe],
    template: `
        <lc-form-field>
            <lc-label>{{ 'admin.access.add' | transloco }}</lc-label>
            <lc-icon lcPrefix>person_add</lc-icon>
            <input
                #input
                lcInput
                autocomplete="off"
                [placeholder]="'admin.access.search' | transloco"
                [lcAutocomplete]="people"
                (input)="search(input.value)"
            />
        </lc-form-field>
        <lc-autocomplete #people (optionSelected)="picked.emit($any($event.option.value())); input.value = ''">
            @for (person of found(); track person.id) {
                <lc-option [value]="person.id">{{ person.name ?? person.id }}</lc-option>
            }
        </lc-autocomplete>
    `,
})
export class PersonPicker {
    /** Its identity */
    public readonly picked = output<string>();

    protected readonly found = signal<{ id: string; name?: string }[]>([]);

    private readonly store = inject(AdminStore);
    private waiting?: ReturnType<typeof setTimeout>;

    protected search(text: string) {
        clearTimeout(this.waiting);

        if (!text.trim()) {
            this.found.set([]);
            return;
        }

        this.waiting = setTimeout(async () => {
            this.found.set(await this.store.search(text.trim()).catch(() => []));
        }, DELAY);
    }
}
