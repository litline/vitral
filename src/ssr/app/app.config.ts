import { ApplicationConfig, inject, isDevMode, provideBrowserGlobalErrorListeners } from '@angular/core';
import { provideClientHydration, withEventReplay } from '@angular/platform-browser';
import { provideRouter, withComponentInputBinding } from '@angular/router';

import { provideTransloco } from '@jsverse/transloco';

import { provideLcTheme } from '@xutyxd/lucernario/core';

import { DEFAULT_LANGUAGE, LANGUAGES } from '@common/i18n/language.const';
import { provideLanguage } from '@common/i18n/language.provider';
import { provideLcIntlTranslations } from '@common/i18n/lc-intl.provider';
import { LEAVING } from '@common/leaving.token';
import { provideApi } from '@common/providers/api.provider';

import { routes } from './app.routes';
import { TransfersStore } from './transfers/transfers.store';
import { AppTranslocoLoader } from './transloco-loader';

export const appConfig: ApplicationConfig = {
    providers: [
        provideBrowserGlobalErrorListeners(),
        provideRouter(routes, withComponentInputBinding()),
        provideApi(),
        provideClientHydration(withEventReplay()),
        // Follows the operating system until the user picks a scheme in the toolbar
        provideLcTheme({ defaultMode: 'system', storageKey: 'vitral-theme' }),
        provideTransloco({
            config: {
                availableLangs: [...LANGUAGES],
                defaultLang: DEFAULT_LANGUAGE,
                prodMode: !isDevMode(),
            },
            loader: AppTranslocoLoader,
        }),
        provideLanguage(),
        provideLcIntlTranslations(),
        { provide: LEAVING, useFactory: (transfers = inject(TransfersStore)) => () => transfers.leave() },
    ],
};
