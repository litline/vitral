import { Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';

import { TranslocoPipe } from '@jsverse/transloco';

import { LlSpark } from '@litline/design/badge';
import { LlIcon } from '@litline/design/icon';
import { LlMeter } from '@litline/design/meter';

import { currentUrl } from '@common/functions/current-url.function';
import { BytesPipe } from '@common/pipes/bytes.pipe';
import { SessionStore } from '@common/stores/session.store';

import { FilesStore } from '../../../files/files.store';
import { LibraryStore } from '../../../library/library.store';
import { TransfersStore } from '../../../transfers/transfers.store';

interface INavItem {
    path: string;
    icon: string;
    label: string;
    count?: number;
}

/** Every screen of the files, with how much there is in each one. At the bottom of the window in phones */
@Component({
    selector: 'app-nav',
    imports: [BytesPipe, LlIcon, LlMeter, LlSpark, RouterLink, TranslocoPipe],
    templateUrl: './app-nav.html',
    styleUrl: './app-nav.scss',
})
export class AppNav {
    private readonly files = inject(FilesStore);
    private readonly library = inject(LibraryStore);
    private readonly url = currentUrl();

    protected readonly session = inject(SessionStore);
    protected readonly transfers = inject(TransfersStore);

    protected readonly items = computed<INavItem[]>(() => {
        const { drafts, trash } = this.library.counts();

        return [
            { path: '/', icon: 'folder_open', label: 'files.title' },
            { path: '/drafts', icon: 'edit_note', label: 'places.drafts.title', count: drafts },
            { path: '/tags', icon: 'sell', label: 'tags.title' },
            { path: '/shares', icon: 'link', label: 'shares.title' },
            { path: '/trash', icon: 'delete', label: 'places.trash.title', count: trash },
        ];
    });
    protected readonly here = computed(() => {
        const [path] = this.url().split(/[?#]/);

        if (path === '/' || /^\/(folders|search)(\/|$)/.test(path)) {
            return '/';
        }

        return `/${path.split('/')[1]}`;
    });
    /** What does not go on without the user, also of other visits */
    protected readonly waiting = computed(
        () => this.transfers.needed() + this.transfers.unfinished().length + this.files.unfinished().length,
    );
}
