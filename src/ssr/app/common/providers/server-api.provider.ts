import { FactoryProvider, inject, REQUEST } from '@angular/core';

import { VitralApiClient } from '@package';

import { EnvironmentService } from '../../../../server/crosscutting/common/services/environment.service';

import { CommonTokens } from '../common.tokens';

/** Client for the server: calls our own API with the cookies of the user's request */
export function provideServerApi(): FactoryProvider {
    return {
        provide: CommonTokens.API,
        useFactory: () => {
            const { ssrUrl } = new EnvironmentService();
            const cookie = inject(REQUEST, { optional: true })?.headers.get('cookie') ?? undefined;

            return new VitralApiClient(ssrUrl, { cookie });
        },
    };
}
