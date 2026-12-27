import { inject } from '@angular/core';
import { ResolveFn } from '@angular/router';

import { SessionStore } from '@common/stores/session.store';

import { SharesStore } from './shares.store';

export const sharesResolver: ResolveFn<boolean> = async () => {
    if (inject(SessionStore).state() === 'ready') {
        await inject(SharesStore).load();
    }

    return true;
};
