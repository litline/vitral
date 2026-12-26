import { inject, Signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router } from '@angular/router';
import { filter, map } from 'rxjs';

/** Address of the screen that is seen. It has to be called where `inject` works */
export function currentUrl(): Signal<string> {
    const router = inject(Router);

    return toSignal(
        router.events.pipe(
            filter((event) => event instanceof NavigationEnd),
            map(() => router.url),
        ),
        { initialValue: router.url },
    );
}
