import { inject } from '@angular/core';
import { ResolveFn } from '@angular/router';

import { SessionStore } from '../stores/session.store';

/** Who is there, before deciding what to show */
export const sessionResolver: ResolveFn<boolean> = async () => {
    await inject(SessionStore).load();

    return true;
};
