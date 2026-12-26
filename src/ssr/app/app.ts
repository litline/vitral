import { afterNextRender, Component, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';

import { TransfersStore } from './transfers/transfers.store';

@Component({
    selector: 'app-root',
    imports: [RouterOutlet],
    templateUrl: './app.html',
})
export class App {
    constructor() {
        const transfers = inject(TransfersStore);

        afterNextRender(() => transfers.init());
    }
}
