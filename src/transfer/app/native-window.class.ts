import { invoke } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';

/** The window of the app, without the frame of the system */
export class NativeWindow {
    private readonly window = getCurrentWindow();

    /** From now on the page draws the bar. It fails in the apps of before */
    public take() {
        return invoke<void>('frame');
    }

    public minimize() {
        return this.window.minimize();
    }

    public toggle() {
        return this.window.toggleMaximize();
    }

    /** As with the button of the system: a page with transfers can still ask */
    public close() {
        return this.window.close();
    }

    public isFull() {
        return this.window.isMaximized();
    }
}
