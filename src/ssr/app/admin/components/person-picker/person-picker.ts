import { Component, inject, output, signal } from '@angular/core';

import { TranslocoPipe } from '@jsverse/transloco';

import { LL_AUTOCOMPLETE } from '@litline/design/autocomplete';
import { LlOption } from '@litline/design/core';
import { LL_FORM_FIELD_DIRECTIVES } from '@litline/design/form-field';
import { LlIcon } from '@litline/design/icon';
import { LlInput } from '@litline/design/input';

import { AdminStore } from '../../admin.store';

const DELAY = 300;

/** Looks for an account of Bia, also of who has never entered in Vitral */
@Component({
    selector: 'app-person-picker',
    imports: [...LL_AUTOCOMPLETE, ...LL_FORM_FIELD_DIRECTIVES, LlIcon, LlInput, LlOption, TranslocoPipe],
    template: `
        <ll-form-field>
            <ll-label>{{ 'admin.people.add' | transloco }}</ll-label>
            <ll-icon llPrefix>person_add</ll-icon>
            <input
                #input
                llInput
                autocomplete="off"
                [placeholder]="'admin.people.search' | transloco"
                [llAutocomplete]="people"
                (input)="search(input.value)"
            />
        </ll-form-field>
        <ll-autocomplete #people (optionSelected)="pick($any($event.option.value())); input.value = ''">
            @for (person of found(); track person.id) {
                <ll-option [value]="person.id">{{ person.name ?? person.id }}</ll-option>
            }
        </ll-autocomplete>
    `,
})
export class PersonPicker {
    public readonly picked = output<{ id: string; name?: string }>();

    protected readonly found = signal<{ id: string; name?: string }[]>([]);

    private readonly store = inject(AdminStore);
    private waiting?: ReturnType<typeof setTimeout>;

    protected pick(identity: string) {
        this.picked.emit(this.found().find(({ id }) => id === identity)!);
        this.found.set([]);
    }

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
