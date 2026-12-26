import { DOCUMENT, inject, Injectable, signal } from '@angular/core';

import { isApp, isPhoneApp } from '../../../../transfer/app/is-app.function';
import type { NativeWindow } from '../../../../transfer/app/native-window.class';

/** The window of the app, when it lets the page draw its bar instead of the one of the system */
@Injectable({ providedIn: 'root' })
export class AppWindow {
    private readonly document = inject(DOCUMENT);
    private readonly mine = signal(false);
    private readonly maximized = signal(false);
    private native?: NativeWindow;

    /** The page has the buttons and moves the window */
    public readonly ours = this.mine.asReadonly();
    public readonly full = this.maximized.asReadonly();

    /** An app of before does not know how to do it, and goes on with the bar of the system */
    public async init() {
        if (!isApp() || isPhoneApp()) {
            return;
        }

        const { NativeWindow: Window } = await import('../../../../transfer/app/native-window.class');
        const native = new Window();

        try {
            await native.take();
        } catch {
            return;
        }

        this.native = native;
        this.mine.set(true);
        this.document.documentElement.classList.add('vitral-window');
        this.document.defaultView?.addEventListener('resize', () => void this.measure());
        await this.measure();
    }

    public minimize() {
        return this.native?.minimize();
    }

    public toggle() {
        return this.native?.toggle();
    }

    public close() {
        return this.native?.close();
    }

    private async measure() {
        this.maximized.set(await this.native!.isFull());
        this.document.documentElement.classList.toggle('vitral-window--full', this.maximized());
    }
}
