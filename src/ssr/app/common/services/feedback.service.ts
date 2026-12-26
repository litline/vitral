import { inject, Injectable } from '@angular/core';
import { firstValueFrom } from 'rxjs';

import { TranslocoService } from '@jsverse/transloco';

import { LcDialog } from '@xutyxd/lucernario/dialog';
import { LcSnackBar } from '@xutyxd/lucernario/snackbar';

type Params = Record<string, string | number>;

/** What the screens tell and ask, always with the texts of the translations */
@Injectable({ providedIn: 'root' })
export class FeedbackService {
    private readonly dialog = inject(LcDialog);
    private readonly snackBar = inject(LcSnackBar);
    private readonly transloco = inject(TranslocoService);

    /** Tells when it could not be done */
    public async attempt(work: () => Promise<unknown>, keyOf: (error: unknown) => string = () => 'error') {
        try {
            await work();

            return true;
        } catch (error) {
            this.refuse(keyOf(error));

            return false;
        }
    }

    public refuse(key: string, params?: Params) {
        this.snackBar.open(this.text(key, params), undefined, { color: 'error' });
    }

    /** With a way back, or something else to do */
    public done(key: string, params: Params, undo: () => void, action = 'undo') {
        this.snackBar
            .open(this.text(key, params), this.text(action))
            .onAction()
            .subscribe(() => undo());
    }

    /** Texts `title`, `text` and `confirm` of the key */
    public confirm(key: string, params?: Params) {
        return firstValueFrom(
            this.dialog.confirm({
                title: this.text(`${key}.title`, params),
                message: this.text(`${key}.text`, params),
                confirmText: this.text(`${key}.confirm`),
                cancelText: this.text('cancel'),
                color: 'error',
            }),
            { defaultValue: false },
        );
    }

    private text(key: string, params?: Params) {
        return this.transloco.translate<string>(key, params);
    }
}
