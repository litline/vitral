import { inject } from '@angular/core';
import { ResolveFn } from '@angular/router';

import { SessionStore } from '@common/stores/session.store';

import { LibraryStore } from '../library/library.store';

import { FilesStore, IArrival } from './files.store';

/** The one of the API */
const LONGEST = 200;

/**
 * Nothing to load for whoever can not enter: the layout does not show the screen. The screen shows it when it is there:
 * the one of before would have the files of this one for a moment
 */
export const filesResolver: ResolveFn<IArrival | undefined> = async ({ data, params, queryParams }) => {
    if (inject(SessionStore).state() === 'ready') {
        const place =
            data['place'] === 'search'
                ? { search: String(queryParams['q'] ?? '').trim().slice(0, LONGEST) }
                : { in: data['place'] };

        return inject(FilesStore).bring(params['id'] ? { folder: params['id'] } : place);
    }

    return undefined;
};

export const libraryResolver: ResolveFn<boolean> = async () => {
    if (inject(SessionStore).state() === 'ready') {
        await inject(LibraryStore).load();
    }

    return true;
};
