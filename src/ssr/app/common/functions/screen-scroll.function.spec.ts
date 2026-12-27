import { Location } from '@angular/common';
import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';

import { screenScroll } from './screen-scroll.function';

@Component({ template: '' })
class Screen {}

describe('screenScroll', () => {
    it('should start from the top, and go back to where it was', async () => {
        TestBed.configureTestingModule({ providers: [provideRouter([{ path: '**', component: Screen }])] });
        const router = TestBed.inject(Router);
        let now = 0;
        const place = TestBed.runInInjectionContext(() => screenScroll(() => now));

        router.initialNavigation();
        await router.navigateByUrl('/files');
        now = 700;
        await router.navigateByUrl('/files/one');
        expect(place()).toBe(0);

        now = 30;
        TestBed.inject(Location).back();
        await vi.waitFor(() => expect(router.url).toBe('/files'));
        expect(place()).toBe(700);

        await router.navigateByUrl('/tags');
        expect(place()).toBe(0);
    });
});
