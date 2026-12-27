import { EnvironmentProviders, importProvidersFrom, LOCALE_ID, Provider } from '@angular/core';
import { provideRouter, withComponentInputBinding } from '@angular/router';

import { TranslocoTestingModule } from '@jsverse/transloco';

import { CommonTokens } from '@common/common.tokens';
import { APP_LANGUAGE } from '@common/i18n/language.provider';

import en from '../src/ssr/app/i18n/en.json';
import es from '../src/ssr/app/i18n/es.json';

import { getApi } from './api.mock';

/** What app.config.ts provides, with a fake client of the API */
export function provideAppTesting(api = getApi()): (EnvironmentProviders | Provider)[] {
    return [
        provideRouter([], withComponentInputBinding()),
        { provide: CommonTokens.API, useValue: api },
        importProvidersFrom(
            TranslocoTestingModule.forRoot({
                langs: { en, es },
                translocoConfig: { availableLangs: ['en', 'es'], defaultLang: 'es' },
                preloadLangs: true,
            }),
        ),
        { provide: APP_LANGUAGE, useValue: 'es' },
        { provide: LOCALE_ID, useValue: 'es' },
    ];
}
