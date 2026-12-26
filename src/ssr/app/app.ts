import { afterNextRender, Component, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';

import { isPhoneApp } from '../../transfer/app/is-app.function';

import { FeedbackService } from '@common/services/feedback.service';

import { TransfersStore } from './transfers/transfers.store';

@Component({
    selector: 'app-root',
    imports: [RouterOutlet],
    templateUrl: './app.html',
})
export class App {
    constructor() {
        const feedback = inject(FeedbackService);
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
        afterNextRender(() => transfers.init());
    }
}
