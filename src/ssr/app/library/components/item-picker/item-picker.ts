import { Component, computed, inject, input, model, signal } from '@angular/core';

import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';

import { LC_AUTOCOMPLETE } from '@xutyxd/lucernario/autocomplete';
import { LcOption } from '@xutyxd/lucernario/core';
import { LC_FORM_FIELD_DIRECTIVES } from '@xutyxd/lucernario/form-field';
import { LcIcon } from '@xutyxd/lucernario/icon';
import { LcInput } from '@xutyxd/lucernario/input';
import { LcSnackBar } from '@xutyxd/lucernario/snackbar';
import { LcTag, LcTagSet } from '@xutyxd/lucernario/tag';

import { Folder, RuleItem } from '@package';

import { plain } from '../../functions/plain.function';
import { LibraryStore } from '../../library.store';

const same = (a: RuleItem, b: RuleItem) => JSON.stringify(a) === JSON.stringify(b);
const MOST = 50;

/** Chooses tags, and also folders when they are given. A tag that is not there is created at once */
@Component({
    selector: 'app-item-picker',
    imports: [
        ...LC_AUTOCOMPLETE,
        ...LC_FORM_FIELD_DIRECTIVES,
        LcIcon,
        LcInput,
        LcOption,
        LcTag,
        LcTagSet,
        TranslocoPipe,
    ],
    templateUrl: './item-picker.html',
    styles: `
        :host {
            display: grid;
            gap: 10px;
        }
        .picker__folder {
            margin-inline-end: 4px;
            vertical-align: -3px;
        }
    `,
})
export class ItemPicker {
    public readonly label = input.required<string>();
    public readonly folders = input<Folder[]>([]);
    public readonly items = model<RuleItem[]>([]);

    protected readonly library = inject(LibraryStore);
    protected readonly query = signal('');
    protected readonly found = computed(() => {
        const query = plain(this.query());
        const matches = (text: string) => plain(text).includes(query);
        const free = (item: RuleItem) => !this.items().some((chosen) => same(chosen, item));

        return {
            tags: this.library
                .tags()
                .filter(({ id, name }) => matches(name) && free({ tag: id }))
                .slice(0, MOST),
            folders: this.folders()
                .filter((folder) => matches(folder.name) && free({ folder: folder.id }))
                .slice(0, MOST),
        };
    });
    /** Capital letters do not make another tag */
    protected readonly fresh = computed(() => {
        const name = this.query().trim().replace(/\s+/g, ' ');
        const known = this.library.tags().some((tag) => tag.name.toLowerCase() === name.toLowerCase());

        return known ? '' : name;
    });

    private readonly snackBar = inject(LcSnackBar);
    private readonly transloco = inject(TranslocoService);

    protected async pick(option: RuleItem | string) {
        this.query.set('');

        if (typeof option !== 'string') {
            this.items.update((items) => [...items, option]);
            return;
        }

        try {
            const { id } = await this.library.createTag(option);

            this.items.update((items) => [...items, { tag: id }]);
        } catch {
            this.snackBar.open(this.transloco.translate('error'), undefined, { color: 'error' });
        }
    }

    protected remove(item: RuleItem) {
        this.items.update((items) => items.filter((one) => one !== item));
    }
}
