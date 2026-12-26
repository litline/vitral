import { TestBed } from '@angular/core/testing';

import { provideAppTesting } from '@mocks/app-testing.mock';

import { App } from './app';

describe('App', () => {
    describe('App instance', () => {
        it('should create the app', () => {
            TestBed.configureTestingModule({ providers: provideAppTesting() });
            const fixture = TestBed.createComponent(App);

            expect(fixture.componentInstance).toBeInstanceOf(App);
        });
    });
});
