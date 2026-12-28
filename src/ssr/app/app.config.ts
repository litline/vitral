import { ApplicationConfig, inject, isDevMode, provideBrowserGlobalErrorListeners } from '@angular/core';
import { provideClientHydration, withEventReplay } from '@angular/platform-browser';
import {
    ActivatedRouteSnapshot,
    PreloadAllModules,
    provideRouter,
    withComponentInputBinding,
    withPreloading,
    withViewTransitions,
} from '@angular/router';

import { provideTransloco } from '@jsverse/transloco';

import { provideLlTheme } from '@litline/design/core';

import { isLinuxApp } from '../../transfer/app/is-app.function';

import { DEFAULT_LANGUAGE, LANGUAGES } from '@common/i18n/language.const';
import { provideLanguage } from '@common/i18n/language.provider';
import { provideLlIntlTranslations } from '@common/i18n/ll-intl.provider';
import { LEAVING } from '@common/leaving.token';
import { provideApi } from '@common/providers/api.provider';

import { routes } from './app.routes';
import { TransfersStore } from './transfers/transfers.store';
import { AppTranslocoLoader } from './transloco-loader';

const pathOf = (route: ActivatedRouteSnapshot): string =>
    [...route.url.map(String), ...route.children.map(pathOf)].join('/');

export const appConfig: ApplicationConfig = {
    providers: [
        provideBrowserGlobalErrorListeners(),
        provideRouter(
            routes,
            withComponentInputBinding(),
            // Once the first one is seen, the rest do not wait for their code
            withPreloading(PreloadAllModules),
            withViewTransitions({
                skipInitialTransition: true,
                // Opening a file, or looking for something, does not change the screen
                onViewTransitionCreated: ({ transition, from, to }) => {
                    if (pathOf(from) === pathOf(to) || isLinuxApp()) {
                        transition.skipTransition();
                    }
                },
            }),
        ),
        provideApi(),
        provideClientHydration(withEventReplay()),
        // Follows the operating system until the user picks a scheme in the toolbar
        provideLlTheme({ app: 'vitral', defaultMode: 'system', storageKey: 'vitral-theme' }),
        provideTransloco({
            config: {
                availableLangs: [...LANGUAGES],
                defaultLang: DEFAULT_LANGUAGE,
                prodMode: !isDevMode(),
            },
            loader: AppTranslocoLoader,
        }),
        provideLanguage(),
        provideLlIntlTranslations(),
        { provide: LEAVING, useFactory: (transfers = inject(TransfersStore)) => () => transfers.leave() },
    ],
};
