import { inject } from '@angular/core';
import { ResolveFn } from '@angular/router';

import { SessionStore } from '@common/stores/session.store';

import { LibraryStore } from '../library/library.store';

import { FilesStore } from './files.store';

/** Nothing to load for whoever can not enter: the layout does not show the screen */
export const filesResolver: ResolveFn<boolean> = async ({ data, params }) => {
    if (inject(SessionStore).state() === 'ready') {
        await inject(FilesStore).open(params['id'] ? { folder: params['id'] } : { in: data['place'] });
    }

    return true;
};

export const libraryResolver: ResolveFn<boolean> = async () => {
    if (inject(SessionStore).state() === 'ready') {
        await inject(LibraryStore).load();
    }

    return true;
};
