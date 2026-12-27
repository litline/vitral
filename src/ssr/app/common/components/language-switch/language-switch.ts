import { Component, computed, inject } from '@angular/core';

import { TranslocoPipe } from '@jsverse/transloco';

import { currentUrl } from '../../functions/current-url.function';
import { LANGUAGE_PARAM, LANGUAGES } from '../../i18n/language.const';
import { APP_LANGUAGE } from '../../i18n/language.provider';

/**
 * Links to the same screen in each language. The server keeps the choice in a cookie and sends back here,
 * so it also works without JavaScript
 */
@Component({
    selector: 'app-language-switch',
    imports: [TranslocoPipe],
    templateUrl: './language-switch.html',
    styleUrl: './language-switch.scss',
})
export class LanguageSwitch {
    protected readonly current = inject(APP_LANGUAGE);

    private readonly url = currentUrl();

    protected readonly links = computed(() => {
        const url = new URL(this.url(), 'http://localhost');

        return LANGUAGES.map((language) => {
            url.searchParams.set(LANGUAGE_PARAM, language);

            // What is behind the `#` is the key of a link: without it, it would not open again
            return { language, href: `${url.pathname}${url.search}${url.hash}` };
        });
    });
}
