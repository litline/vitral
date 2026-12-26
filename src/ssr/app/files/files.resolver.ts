import { inject } from '@angular/core';
import { ResolveFn } from '@angular/router';

import { SessionStore } from '@common/stores/session.store';

import { FilesStore } from './files.store';

/** Nothing to load for whoever can not enter: the layout does not show the screen */
export const filesResolver: ResolveFn<boolean> = async () => {
    if (inject(SessionStore).state() === 'ready') {
        await inject(FilesStore).load();
    }

    return true;
};
