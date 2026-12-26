import { InjectionToken } from '@angular/core';

/** Forgets what this browser has of the user, before the session is closed */
export const LEAVING = new InjectionToken<() => Promise<void>>('LEAVING', {
    providedIn: 'root',
    factory: () => async () => {},
});
