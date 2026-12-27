import { Component, computed, inject, input, LOCALE_ID, model, signal } from '@angular/core';

import { TranslocoPipe } from '@jsverse/transloco';

import { LlButton } from '@litline/design/button';
import { LlCheckbox } from '@litline/design/checkbox';

import { ShareFile } from '@package';

import { BytesPipe } from '@common/pipes/bytes.pipe';

/** With thousands of them, the dialog would take long to appear */
const PAGE = 200;

/** Files to choose from. `chosen` has their ids */
@Component({
    selector: 'app-share-file-list',
    imports: [BytesPipe, LlButton, LlCheckbox, TranslocoPipe],
    template: `
        @if (files().length > 1) {
            <div class="share-file-list__all">
                <ll-checkbox
                    [checked]="chosen().size === files().length"
                    [indeterminate]="!!chosen().size && chosen().size < files().length"
                    (change)="toggleAll()"
                    >{{ 'shares.files.all' | transloco: { count: files().length } }}</ll-checkbox
                >
            </div>
        }
        <ul>
            @for (file of sorted().slice(0, shown()); track file.id) {
                <li>
                    <ll-checkbox [checked]="chosen().has(file.id)" (change)="toggle(file)">
                        <span class="vitral-break">{{ file.name }}</span>
                        @if (file.path.length) {
                            <span class="ll-caption vitral-muted vitral-break">{{ file.path.join(' / ') }}</span>
                        }
                    </ll-checkbox>
                    <span class="ll-body-sm vitral-muted ll-tabular">{{ file.size | bytes }}</span>
                </li>
            }
        </ul>
        @if (files().length > shown()) {
            <button ll-button type="button" size="sm" (click)="shown.set(shown() + page)">
                {{ 'files.more' | transloco }}
            </button>
        }
    `,
    styles: `
        ul {
            margin: 0;
            padding: 0;
            list-style: none;
        }

        li,
        .share-file-list__all {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 14px;
            min-height: 44px;
            padding-block: 8px;
            box-sizing: border-box;
            border-bottom: 1px solid var(--ll-seam);
        }

        li > span {
            white-space: nowrap;
        }

        .ll-caption {
            display: block;
        }

        button {
            margin-top: 14px;
        }
    `,
})
export class ShareFileList {
    public readonly files = input.required<ShareFile[]>();
    public readonly chosen = model.required<ReadonlySet<string>>();

    private readonly locale = inject(LOCALE_ID);

    protected readonly page = PAGE;
    protected readonly shown = signal(PAGE);
    protected readonly sorted = computed(() => {
        const key = ({ path, name }: ShareFile) => [...path, name].join('/');

        return [...this.files()].sort((a, b) => key(a).localeCompare(key(b), this.locale, { numeric: true }));
    });

    protected toggle({ id }: ShareFile) {
        this.chosen.update((ids) => {
            const next = new Set(ids);

            if (!next.delete(id)) {
                next.add(id);
            }

            return next;
        });
    }

    protected toggleAll() {
        const all = this.chosen().size === this.files().length;

        this.chosen.set(new Set(all ? [] : this.files().map(({ id }) => id)));
    }
}
