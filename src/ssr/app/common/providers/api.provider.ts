import { DOCUMENT, FactoryProvider, inject } from '@angular/core';

import { VitralApiClient } from '@package';

import { CommonTokens } from '../common.tokens';

/** Client for the browser */
export function provideApi(): FactoryProvider {
    return {
        provide: CommonTokens.API,
        useFactory: () => new VitralApiClient(inject(DOCUMENT).location.origin),
    };
}
