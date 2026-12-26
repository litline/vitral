import { Component, inject, TransferState } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { provideAppTesting } from '@mocks/app-testing.mock';
import { getApi } from '@mocks/api.mock';

import { APP_VERSION, VERSION_STATE } from './app-version.provider';

@Component({ template: 'Vitral {{ version() }}' })
class Screen {
    protected readonly version = inject(APP_VERSION);
}

describe('APP_VERSION', () => {
    let api: ReturnType<typeof getApi>;

    beforeEach(() => {
        api = getApi();
        TestBed.configureTestingModule({ providers: provideAppTesting(api) });
    });

    it('should use the one that came with the page', () => {
        TestBed.inject(TransferState).set(VERSION_STATE, '1.2.0');

        expect(TestBed.inject(APP_VERSION)()).toBe('1.2.0');
        expect(api.healthCheck).not.toHaveBeenCalled();
    });

    it('should ask the API when the screen is only rendered in the browser', async () => {
        api.healthCheck.mockResolvedValue({ code: 200, timestamp: '', uptime: 1, version: '1.2.0' });

        const fixture = TestBed.createComponent(Screen);

        await vi.waitFor(async () => {
            await fixture.whenStable();
            expect((fixture.nativeElement as HTMLElement).textContent).toMatch(/Vitral\s+1\.2\.0/);
        });
    });

    it('should show nothing when the API fails', async () => {
        api.healthCheck.mockRejectedValue(new Error('Any'));

        const fixture = TestBed.createComponent(Screen);
        await fixture.whenStable();

        expect((fixture.nativeElement as HTMLElement).textContent!.trim()).toBe('Vitral');
    });
});
