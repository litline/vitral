import { InjectionToken } from '@angular/core';

import { BiaApiClient } from '@litline/bia';

/** Creates the client of Bia, in the browser of who administrates: the changes of permissions are its own */
export const BIA = new InjectionToken<(url: string) => Pick<BiaApiClient, 'applications'>>('BIA', {
    providedIn: 'root',
    factory: () => (url) => new BiaApiClient(url),
});
