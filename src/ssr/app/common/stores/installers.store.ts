import { computed, DOCUMENT, inject, Injectable, REQUEST, signal } from '@angular/core';

import { Installer } from '@package';

import { CommonTokens } from '../common.tokens';
import { onceRendered } from '../functions/once-rendered.function';
import { systemOf } from '../functions/system-of.function';

/** The first one of each system is the one that is recommended there */
const ORDER: Installer['format'][] = ['exe', 'deb', 'AppImage', 'apk'];

/** The app that can be installed, and which one is for this device */
@Injectable({ providedIn: 'root' })
export class InstallersStore {
    private readonly api = inject(CommonTokens.API);
    private readonly request = inject(REQUEST, { optional: true });
    private readonly window = inject(DOCUMENT).defaultView;
    private readonly installers = signal<Installer[]>([]);
    // It is only an offer: without it, everything else works
    private readonly first = onceRendered('INSTALLERS', () => this.api.installers().catch(() => []));

    /** The same in the server and in the browser */
    private readonly system = systemOf(
        this.request?.headers.get('user-agent') ?? this.window?.navigator?.userAgent ?? '',
    );

    public readonly all = this.installers.asReadonly();
    public readonly recommended = computed(() => this.all().find(({ system }) => system === this.system));
    public readonly others = computed(() => this.all().filter((one) => one !== this.recommended()));

    public async load() {
        const installers = await this.first();

        this.installers.set([...installers].sort((a, b) => ORDER.indexOf(a.format) - ORDER.indexOf(b.format)));
    }
}
