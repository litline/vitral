import { afterNextRender, Component, inject, signal } from '@angular/core';

import { TranslocoPipe } from '@jsverse/transloco';

import { LlAlert } from '@litline/design/alert';
import { LlButton } from '@litline/design/button';
import { LlProgressBar } from '@litline/design/progress-bar';
import { LL_TABS } from '@litline/design/tabs';

import { SessionStore } from '@common/stores/session.store';

import { AdminStore } from './admin.store';
import { Activities } from './components/activity/activities';
import { Claims } from './components/claims/claims';
import { Links } from './components/links/links';
import { People } from './components/people/people';
import { Profiles } from './components/profiles/profiles';
import { Space } from './components/space/space';

/** Who can do what, how much there is, and what is shared. Each one only has the parts that it was given */
@Component({
    selector: 'app-admin',
    imports: [
        ...LL_TABS,
        Activities,
        Claims,
        Links,
        LlAlert,
        LlButton,
        LlProgressBar,
        People,
        Profiles,
        Space,
        TranslocoPipe,
    ],
    providers: [AdminStore],
    templateUrl: './admin.html',
    styleUrl: './admin.scss',
})
export class Admin {
    protected readonly session = inject(SessionStore);
    protected readonly store = inject(AdminStore);
    protected readonly state = signal<'loading' | 'ready' | 'error'>('loading');

    constructor() {
        // Bia only knows the browser of who administrates
        afterNextRender(() => void this.load());
    }

    protected async load() {
        this.state.set('loading');

        try {
            await this.store.load();
            this.state.set('ready');
        } catch {
            this.state.set('error');
        }
    }
}
