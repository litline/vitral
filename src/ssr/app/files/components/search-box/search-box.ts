import { afterRenderEffect, Component, computed, DestroyRef, ElementRef, inject, viewChild } from '@angular/core';
import { Router } from '@angular/router';

import { TranslocoPipe } from '@jsverse/transloco';

import { LL_FORM_FIELD_DIRECTIVES } from '@litline/design/form-field';
import { LlIcon } from '@litline/design/icon';
import { LlInput } from '@litline/design/input';

import { currentUrl } from '@common/functions/current-url.function';

/** Milliseconds without writing */
const PAUSE = 300;

/** Looks for files and folders from any screen. In its own one it does it while the user writes */
@Component({
    selector: 'app-search-box',
    imports: [...LL_FORM_FIELD_DIRECTIVES, LlIcon, LlInput, TranslocoPipe],
    template: `
        <form role="search" (submit)="$event.preventDefault(); search()">
            <ll-form-field>
                <ll-icon llPrefix>search</ll-icon>
                <input
                    #box
                    llInput
                    type="search"
                    name="q"
                    maxlength="200"
                    autocomplete="off"
                    enterkeyhint="search"
                    [attr.aria-label]="'search.label' | transloco"
                    [placeholder]="'search.label' | transloco"
                    [attr.value]="text()"
                    (input)="write()"
                />
            </ll-form-field>
        </form>
    `,
    styles: `
        :host {
            display: block;
        }
    `,
})
export class SearchBox {
    private readonly router = inject(Router);
    private readonly url = currentUrl();
    private readonly box = viewChild.required<ElementRef<HTMLInputElement>>('box');

    /** Its screen is the one that is seen */
    protected readonly live = computed(() => /^\/search(\?|$)/.test(this.url()));
    protected readonly text = computed(() => String(this.router.parseUrl(this.url()).queryParams['q'] ?? ''));

    private asked?: string;
    private waiting?: ReturnType<typeof setTimeout>;

    constructor() {
        inject(DestroyRef).onDestroy(() => this.stop());
        afterRenderEffect(() => {
            const text = this.text();

            // The answer to what it asked for: meanwhile the user may have written more
            if (text !== this.asked) {
                this.asked = undefined;
                this.box().nativeElement.value = text;
            }
        });
        afterRenderEffect(() => {
            // Whoever has just started to look for something goes on writing
            if (this.live()) {
                const { nativeElement } = this.box();

                nativeElement.focus();
                nativeElement.setSelectionRange(nativeElement.value.length, nativeElement.value.length);
            }
        });
    }

    protected write() {
        this.stop();

        if (this.live()) {
            this.waiting = setTimeout(() => this.search(), PAUSE);
        }
    }

    protected search() {
        const q = this.box().nativeElement.value.trim();

        this.stop();
        this.asked = q;
        void this.router.navigate(['/search'], {
            queryParams: q ? { q } : {},
            // Going back does not go letter by letter
            replaceUrl: this.live(),
        });
    }

    private stop() {
        clearTimeout(this.waiting);
    }
}
