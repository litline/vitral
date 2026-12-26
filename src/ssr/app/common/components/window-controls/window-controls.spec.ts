import { TestBed } from '@angular/core/testing';

import { provideAppTesting } from '@mocks/app-testing.mock';

import { NativeWindow } from '../../../../../transfer/app/native-window.class';

import { AppWindow } from '../../services/app-window.service';
import { AppHeader } from '../app-header/app-header';

describe('WindowControls', () => {
    const native = { take: vi.fn(), minimize: vi.fn(), toggle: vi.fn(), close: vi.fn(), isFull: vi.fn() };
    const render = async () => {
        TestBed.configureTestingModule({ providers: provideAppTesting() });
        await TestBed.inject(AppWindow).init();
        const fixture = TestBed.createComponent(AppHeader);
        await fixture.whenStable();
        const element = fixture.nativeElement as HTMLElement;

        return {
            element,
            fixture,
            button: (label: string) => element.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!,
        };
    };

    beforeEach(() => {
        vi.stubGlobal('isTauri', true);
        // The real one needs a window
        vi.stubGlobal('__TAURI_INTERNALS__', { metadata: { currentWindow: { label: 'main' } }, invoke: vi.fn() });
        (Object.keys(native) as (keyof typeof native)[]).forEach((method) =>
            vi.spyOn(NativeWindow.prototype, method).mockImplementation(native[method]),
        );
        native.take.mockResolvedValue(undefined);
        native.isFull.mockResolvedValue(false);
    });
    afterEach(() => {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
        document.documentElement.className = '';
    });

    it('should be the bar of the window in the app', async () => {
        const { element, fixture, button } = await render();
        expect(element.dataset['tauriDragRegion']).toBe('deep');
        expect(document.documentElement.classList).toContain('vitral-window');

        button('Minimizar').click();
        button('Maximizar').click();
        expect(native.minimize).toHaveBeenCalled();
        expect(native.toggle).toHaveBeenCalled();
        native.isFull.mockResolvedValue(true);
        dispatchEvent(new Event('resize'));
        await vi.waitFor(() => expect(document.documentElement.classList).toContain('vitral-window--full'));
        await fixture.whenStable();
        expect(button('Restaurar el tamaño')).not.toBeNull();

        button('Cerrar la ventana').click();
        expect(native.close).toHaveBeenCalled();
    });

    it('should leave the one of the system in the apps of before, in phones and in browsers', async () => {
        native.take.mockRejectedValue(new Error('Command frame not found'));
        expect((await render()).button('Minimizar')).toBeNull();

        TestBed.resetTestingModule();
        native.take.mockClear();
        vi.stubGlobal('navigator', { userAgent: 'Android' });
        expect((await render()).button('Minimizar')).toBeNull();
        TestBed.resetTestingModule();
        vi.stubGlobal('isTauri', false);
        expect((await render()).element.dataset['tauriDragRegion']).toBeUndefined();
        expect(native.take).not.toHaveBeenCalled();
    });
});
