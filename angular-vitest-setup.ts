import 'reflect-metadata';

import { registerLocaleData } from '@angular/common';
import localeEs from '@angular/common/locales/es';
import { beforeEach, vi } from 'vitest';

registerLocaleData(localeEs);

// Calls are counted from the start in each test
beforeEach(() => void vi.clearAllMocks());

// jsdom gaps used by @xutyxd/lucernario (theme and overlays)
if (!window.matchMedia) {
    Object.defineProperty(window, 'matchMedia', {
        writable: true,
        value: (query: string): MediaQueryList =>
            ({
                matches: false,
                media: query,
                onchange: null,
                addListener: () => undefined,
                removeListener: () => undefined,
                addEventListener: () => undefined,
                removeEventListener: () => undefined,
                dispatchEvent: () => false,
            }) as MediaQueryList,
    });
}
