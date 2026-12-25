import { TestBed } from '@angular/core/testing';

import { provideAppTesting } from '@mocks/app-testing.mock';

import { Home } from './home';

describe('Home', () => {
    it('should say what Vitral is in the language of the user', async () => {
        TestBed.configureTestingModule({ providers: provideAppTesting() });
        const fixture = TestBed.createComponent(Home);
        await fixture.whenStable();

        const text = (fixture.nativeElement as HTMLElement).textContent;

        expect(text).toContain('Vitral');
        expect(text).toContain('Las carpetas son reglas');
    });
});
