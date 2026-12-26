import { inject, Provider } from '@angular/core';

import { TranslocoService } from '@jsverse/transloco';

import { LcIntl } from '@xutyxd/lucernario/core';

/**
 * Texts of the components of Lucernario (close, show password, paginator...) in the language of the screens.
 * They are read when rendering, so they follow the active language of Transloco (`lc.*` keys).
 */
export function provideLcIntlTranslations(): Provider {
    return {
        provide: LcIntl,
        useFactory: () => {
            const transloco = inject(TranslocoService);
            const intl = new LcIntl();
            const texts = Object.keys(intl).filter(
                (key) => typeof intl[key as keyof LcIntl] === 'string',
            ) as (keyof LcIntl)[];

            for (const key of texts) {
                const fallback = intl[key] as string;
                Object.defineProperty(intl, key, {
                    get: () => {
                        const text = transloco.translate(`lc.${key}`);

                        return text === `lc.${key}` ? fallback : text;
                    },
                });
            }

            intl.otpDigitLabel = (index, length) =>
                transloco.translate('lc.otpDigitLabel', { index: index + 1, length });
            intl.rangeLabel = (page, pageSize, length) => {
                const start = Math.min(page * pageSize + 1, length);
                const end = Math.min((page + 1) * pageSize, length);

                return transloco.translate('lc.rangeLabel', { start, end, length });
            };

            intl.partsLabel = (done, total) => transloco.translate('lc.partsLabel', { done, total });

            return intl;
        },
    };
}
