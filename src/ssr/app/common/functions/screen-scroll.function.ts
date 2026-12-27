import { inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, NavigationStart, ResolveEnd, Router } from '@angular/router';

/**
 * Where each screen was left. The router only knows how to do it with the whole window, and here only a part of it moves.
 * Returns where the one that has just arrived has to be: going back, where it was. It has to be called where `inject`
 * works
 */
export function screenScroll(now: () => number): () => number {
    const places = new Map<number, number>();
    let last = 0;
    let back: number | undefined;

    inject(Router)
        .events.pipe(takeUntilDestroyed())
        .subscribe((event) => {
            if (event instanceof NavigationStart) {
                back = event.restoredState?.navigationId;
            } else if (event instanceof ResolveEnd) {
                // The last moment with the screen of before
                places.set(last, now());
            } else if (event instanceof NavigationEnd) {
                last = event.id;
            }
        });

    return () => (back === undefined ? 0 : (places.get(back) ?? 0));
}
