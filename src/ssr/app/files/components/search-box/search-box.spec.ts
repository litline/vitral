import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';

import { provideAppTesting } from '@mocks/app-testing.mock';

import { SearchBox } from './search-box';

@Component({ template: '' })
class Screen {}

describe('SearchBox', () => {
    let router: Router;
    let input: HTMLInputElement;
    const write = (text: string) => {
        input.value = text;
        input.dispatchEvent(new Event('input'));
    };

    beforeEach(async () => {
        TestBed.configureTestingModule({
            providers: [...provideAppTesting(), provideRouter([{ path: '**', component: Screen }])],
        });
        router = TestBed.inject(Router);
        const fixture = TestBed.createComponent(SearchBox);
        document.body.append(fixture.nativeElement);
        await fixture.whenStable();
        input = fixture.nativeElement.querySelector('input');
    });
    afterEach(() => document.body.replaceChildren());

    const go = async (url: string) => {
        await router.navigateByUrl(url);
        TestBed.tick();
    };

    it('should go to its screen from another one, only when it is asked', async () => {
        await go('/tags');
        const navigate = vi.spyOn(router, 'navigate').mockResolvedValue(true);
        write('playa');
        await new Promise((resolve) => setTimeout(resolve, 400));
        expect(navigate).not.toHaveBeenCalled();

        input.form!.dispatchEvent(new Event('submit', { cancelable: true }));
        expect(navigate).toHaveBeenCalledExactlyOnceWith(['/search'], {
            queryParams: { q: 'playa' },
            replaceUrl: false,
        });
    });

    it('should look for it while the user writes in its screen, without touching what it writes', async () => {
        await go('/search?q=a');
        expect(input.value).toBe('a');
        expect(document.activeElement).toBe(input);

        write('playa ');
        await vi.waitFor(() => expect(router.url).toBe('/search?q=playa'));
        TestBed.tick();
        expect(input.value).toBe('playa ');

        await go('/');
        expect(input.value).toBe('');
    });
});
