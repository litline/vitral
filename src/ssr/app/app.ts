import { afterNextRender, Component, effect, inject } from '@angular/core';
import { Router, RouterOutlet } from '@angular/router';

import { isPhoneApp } from '../../transfer/app/is-app.function';

import { AppWindow } from '@common/services/app-window.service';
import { FeedbackService } from '@common/services/feedback.service';

import { TransfersStore } from './transfers/transfers.store';

@Component({
    selector: 'app-root',
    imports: [RouterOutlet],
    templateUrl: './app.html',
})
export class App {
    /** Transfers that were waiting for the user */
    private needed = 0;

    constructor() {
        const feedback = inject(FeedbackService);
        const frame = inject(AppWindow);
        const router = inject(Router);
        const transfers = inject(TransfersStore);

        // A browser says it itself
        transfers.saved.subscribe(({ id, name }) =>
            feedback.done(
                'transfers.saved',
                { name },
                () => void feedback.attempt(async () => (await transfers.app)?.reveal(id)),
                isPhoneApp() ? 'transfers.open' : 'transfers.reveal',
            ),
        );
        // In its screen it is already seen
        effect(() => {
            const needed = transfers.needed();

            if (needed > this.needed && !router.url.startsWith('/transfers')) {
                feedback.done('transfers.needed', {}, () => void router.navigate(['/transfers']), 'transfers.see');
            }

            this.needed = needed;
        });
        afterNextRender(() => {
            transfers.init();
            void frame.init();
        });
    }
}
