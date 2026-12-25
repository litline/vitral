import { InjectionToken } from '@angular/core';

import { VitralApiClient } from '@package';

export const CommonTokens = {
    /** Client of our API. See `provideApi` and `provideServerApi` */
    API: new InjectionToken<VitralApiClient>('API'),
} as const;
