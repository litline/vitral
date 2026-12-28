import { afterNextRender, afterRenderEffect, Component, computed, ElementRef, inject, input, signal, viewChild } from '@angular/core';
import { RouterLink, RouterOutlet } from '@angular/router';

import { TranslocoPipe } from '@jsverse/transloco';

import { LlAlert } from '@litline/design/alert';
import { LlButton, LlIconButton } from '@litline/design/button';
import { LlDropTarget } from '@litline/design/dropzone';
import { LlIcon } from '@litline/design/icon';
import { LlToolbarSpacer } from '@litline/design/toolbar';

import { AccountMenu } from '@common/components/account-menu/account-menu';
import { AppHeader } from '@common/components/app-header/app-header';
import { GetApp } from '@common/components/get-app/get-app';
import { LanguageSwitch } from '@common/components/language-switch/language-switch';
import { LivingLogo } from '@common/components/living-logo/living-logo';
import { ThemeToggle } from '@common/components/theme-toggle/theme-toggle';
import { WindowControls } from '@common/components/window-controls/window-controls';
import { currentUrl } from '@common/functions/current-url.function';
import { screenScroll } from '@common/functions/screen-scroll.function';
import { APP_VERSION } from '@common/providers/app-version.provider';
import { AppWindow } from '@common/services/app-window.service';
import { InstallersStore } from '@common/stores/installers.store';
import { SessionStore } from '@common/stores/session.store';

import { isApp } from '../../../transfer/app/is-app.function';

import { SearchBox } from '../files/components/search-box/search-box';
import { UploadsService } from '../files/uploads.service';

import { AppNav } from './components/app-nav/app-nav';

/** Around every screen. Whoever can not enter sees why, instead of the screen */
@Component({
    selector: 'app-layout',
    imports: [
        AccountMenu,
        AppHeader,
        AppNav,
        GetApp,
        LanguageSwitch,
        LivingLogo,
        LlAlert,
        LlButton,
        LlDropTarget,
        LlIcon,
        LlIconButton,
        LlToolbarSpacer,
        RouterLink,
        RouterOutlet,
        SearchBox,
        ThemeToggle,
        TranslocoPipe,
        WindowControls,
    ],
    templateUrl: './layout.html',
    styleUrl: './layout.scss',
})
export class Layout {
    /** `?login=failed`, when the server could not finish the login */
    public readonly login = input<string>();

    private readonly content = viewChild<ElementRef<HTMLElement>>('content');

    protected readonly frame = inject(AppWindow);
    protected readonly installers = inject(InstallersStore);
    protected readonly session = inject(SessionStore);
    protected readonly uploads = inject(UploadsService);
    protected readonly url = currentUrl();
    protected readonly version = inject(APP_VERSION);
    protected readonly app = isApp();
    /** The app opens the browser of the user, and enters by itself when it ends there */
    protected readonly waiting = signal(false);
    /** The logo draws itself when the page is ready */
    protected readonly drawn = signal(false);

    private readonly path = computed(() => this.url().split(/[?#]/)[0]);
    protected readonly searching = computed(() => this.path() === '/search');

    constructor() {
        afterNextRender(() => this.drawn.set(true));
        const place = screenScroll(() => this.content()?.nativeElement.scrollTop ?? 0);

        // Another screen starts from the top, and one of before, where it was. It is in the first phase that writes, so a
        // screen that wants to show something further down does it after this
        afterRenderEffect({
            write: () => {
                this.path();
                this.content()?.nativeElement.scrollTo?.({ top: place() });
            },
        });
    }

    protected enter() {
        this.waiting.set(this.app);
    }
}
