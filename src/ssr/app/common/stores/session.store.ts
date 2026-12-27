import { computed, inject, Injectable, signal } from '@angular/core';

import { Me, MeUpdate, Permission } from '@package';

import { CommonTokens } from '../common.tokens';
import { onceRendered } from '../functions/once-rendered.function';

type Session = { state: 'anonymous' | 'error' } | { state: 'known'; me: Me };

/** Each one opens a part of the administration. `configure` brings all of them */
const ADMIN: Permission[] = ['people:view', 'storage:view', 'links:view', 'claims:view', 'activity:view'];

/** Who is using Vitral, and what it can do */
@Injectable({ providedIn: 'root' })
export class SessionStore {
    private readonly api = inject(CommonTokens.API);
    private readonly session = signal<Session>({ state: 'anonymous' });
    private readonly first = onceRendered('SESSION', () => this.ask());

    public readonly me = computed(() => {
        const session = this.session();

        return session.state === 'known' ? session.me : undefined;
    });
    public readonly state = computed(() => {
        const me = this.me();

        if (!me) {
            return this.session().state as 'anonymous' | 'error';
        }

        return me.permissions.includes('use') ? 'ready' : 'forbidden';
    });

    public readonly canUpload = computed(() => this.can('uploads:manage'));
    /** To make links. The ones there are can always be seen and closed */
    public readonly canShare = computed(() => this.can('sharing:manage') && this.me()?.limits.maxLinks !== 0);
    /** Some part of the administration, at least */
    public readonly administrates = computed(() => ADMIN.some((permission) => this.can(permission)));

    public can(permission: Permission) {
        return !!this.me()?.permissions.includes(permission);
    }

    public async load() {
        this.session.set(await this.first());
    }

    /** The space changes with every upload and deletion */
    public async refresh() {
        const session = await this.ask();

        // It is only a moment without network: what is on the screen is still useful
        if (session.state !== 'error') {
            this.session.set(session);
        }
    }

    /** What each one chooses for itself */
    public async update(settings: MeUpdate) {
        await this.api.updateMe(settings);
        this.session.update((session) =>
            session.state === 'known' ? { ...session, me: { ...session.me, ...settings } } : session,
        );
    }

    private async ask(): Promise<Session> {
        try {
            return { state: 'known', me: await this.api.me() };
        } catch (error) {
            return { state: (error as { status?: number }).status === 401 ? 'anonymous' : 'error' };
        }
    }
}
