import { afterNextRender, Component, DestroyRef, ElementRef, inject, input, viewChild } from '@angular/core';
import { Router } from '@angular/router';

import { TranslocoPipe } from '@jsverse/transloco';

import { LC_FORM_FIELD_DIRECTIVES } from '@xutyxd/lucernario/form-field';
import { LcIcon } from '@xutyxd/lucernario/icon';
import { LcInput } from '@xutyxd/lucernario/input';

/** Milliseconds without writing */
const PAUSE = 300;

/** Looks for files and folders. In its own screen it does it while the user writes */
@Component({
    selector: 'app-search-box',
    imports: [...LC_FORM_FIELD_DIRECTIVES, LcIcon, LcInput, TranslocoPipe],
    template: `
        <form role="search" (submit)="$event.preventDefault(); search()">
            <lc-form-field>
                <lc-label>{{ 'search.label' | transloco }}</lc-label>
                <lc-icon lcPrefix>search</lc-icon>
                <input
                    #box
                    lcInput
                    type="search"
                    name="q"
                    maxlength="200"
                    autocomplete="off"
                    enterkeyhint="search"
                    [value]="text()"
                    (input)="write()"
                />
            </lc-form-field>
        </form>
    `,
    styles: `
        :host {
            display: block;
            max-width: 560px;
        }
    `,
})
export class SearchBox {
    public readonly text = input('');
    public readonly live = input(false);

    private readonly router = inject(Router);
    private readonly box = viewChild.required<ElementRef<HTMLInputElement>>('box');

    private waiting?: ReturnType<typeof setTimeout>;

    constructor() {
        inject(DestroyRef).onDestroy(() => this.stop());
        afterNextRender(() => {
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
