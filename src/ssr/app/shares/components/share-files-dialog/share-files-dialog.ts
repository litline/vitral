import { DialogRef } from '@angular/cdk/dialog';
import { afterNextRender, Component, computed, inject, LOCALE_ID, signal } from '@angular/core';

import { TranslocoPipe } from '@jsverse/transloco';

import { LlAlert } from '@litline/design/alert';
import { LlButton } from '@litline/design/button';
import { LlCheckbox } from '@litline/design/checkbox';
import { LL_DIALOG, LL_DIALOG_DATA } from '@litline/design/dialog';
import { LlProgressBar } from '@litline/design/progress-bar';

import { Share, ShareFile } from '@package';

import { BytesPipe } from '@common/pipes/bytes.pipe';

import { SharesStore } from '../../shares.store';

/** With thousands of them, the dialog would take long to appear */
const PAGE = 200;
/** The most that the API takes in one request */
const BATCH = 1000;

/** What is seen in a link, to take something out */
@Component({
    selector: 'app-share-files-dialog',
    imports: [...LL_DIALOG, BytesPipe, LlAlert, LlButton, LlCheckbox, LlProgressBar, TranslocoPipe],
    template: `
        <ll-dialog-header>
            <h2 llDialogTitle class="vitral-break">{{ share.title }}</h2>
        </ll-dialog-header>
        <ll-dialog-content>
            @if (failed()) {
                <ll-alert color="error" icon="error">{{ 'error' | transloco }}</ll-alert>
            }
            <p class="ll-body-md vitral-muted">{{ 'shares.files.text' | transloco }}</p>
            @if (files(); as files) {
                <ul>
                    @for (file of files.slice(0, shown()); track file.id) {
                        <li>
                            <ll-checkbox [checked]="chosen().has(file.id)" (change)="toggle(file)">
                                <span class="vitral-break">{{ file.name }}</span>
                                @if (file.path.length) {
                                    <span class="ll-caption vitral-muted vitral-break">{{
                                        file.path.join(' / ')
                                    }}</span>
                                }
                            </ll-checkbox>
                            <span class="ll-body-sm vitral-muted ll-tabular">{{ file.size | bytes }}</span>
                        </li>
                    }
                </ul>
                @if (files.length > shown()) {
                    <button ll-button type="button" size="sm" (click)="shown.set(shown() + page)">
                        {{ 'files.more' | transloco }}
                    </button>
                }
            } @else if (!failed()) {
                <ll-progress-bar mode="indeterminate" [attr.aria-label]="'ll.loading' | transloco" />
            }
        </ll-dialog-content>
        <ll-dialog-actions>
            <button ll-button="text" type="button" (click)="ref.close()">{{ 'details.close' | transloco }}</button>
            <button
                ll-button="filled"
                type="button"
                [disabled]="!chosen().size"
                [loading]="working()"
                (click)="remove()"
            >
                {{ 'shares.files.remove' | transloco: { count: chosen().size } }}
            </button>
        </ll-dialog-actions>
    `,
    styles: `
        p,
        ul {
            margin: 0;
            padding: 0;
            list-style: none;
        }

        li {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 14px;
            min-height: 44px;
            padding-block: 8px;
            box-sizing: border-box;
            border-bottom: 1px solid var(--ll-seam);

            > span {
                white-space: nowrap;
            }
        }

        .ll-caption {
            display: block;
        }
    `,
})
export class ShareFilesDialog {
    protected readonly ref = inject<DialogRef<void>>(DialogRef);
    protected readonly share = inject<{ share: Share }>(LL_DIALOG_DATA).share;
    protected readonly page = PAGE;
    protected readonly shown = signal(PAGE);
    protected readonly failed = signal(false);
    protected readonly working = signal(false);

    private readonly locale = inject(LOCALE_ID);
    private readonly store = inject(SharesStore);
    private readonly loaded = signal<ShareFile[] | undefined>(undefined);

    protected readonly chosen = signal<ReadonlySet<string>>(new Set());
    protected readonly files = computed(() => {
        const key = ({ path, name }: ShareFile) => [...path, name].join('/');

        const files = this.loaded();

        return files && [...files].sort((a, b) => key(a).localeCompare(key(b), this.locale, { numeric: true }));
    });

    constructor() {
        afterNextRender(async () => {
            try {
                this.loaded.set(await this.store.filesOf(this.share));
            } catch {
                this.failed.set(true);
            }
        });
    }

    protected toggle({ id }: ShareFile) {
        this.chosen.update((ids) => {
            const next = new Set(ids);

            if (!next.delete(id)) {
                next.add(id);
            }

            return next;
        });
    }

    protected async remove() {
        const ids = [...this.chosen()];

        this.working.set(true);
        this.failed.set(false);

        try {
            for (let index = 0; index < ids.length; index += BATCH) {
                await this.store.removeFiles(this.share, ids.slice(index, index + BATCH));
            }

            this.ref.close();
        } catch {
            this.failed.set(true);
            this.working.set(false);
        }
    }
}
