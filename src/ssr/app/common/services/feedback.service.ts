import { formatNumber } from '@angular/common';
import { inject, Injectable, LOCALE_ID } from '@angular/core';
import { firstValueFrom } from 'rxjs';

import { TranslocoService } from '@jsverse/transloco';

import { LlDialog } from '@litline/design/dialog';
import { LlSnackBar } from '@litline/design/snackbar';

/** Time to read it and to press its button. Nothing stays there until somebody closes it */
const WITH_ACTION = 10_000;

type Params = Record<string, string | number>;

/** What the screens tell and ask, always with the texts of the translations */
@Injectable({ providedIn: 'root' })
export class FeedbackService {
    private readonly dialog = inject(LlDialog);
    private readonly locale = inject(LOCALE_ID);
    private readonly snackBar = inject(LlSnackBar);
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
        this.snackBar.open(this.text(key, params), undefined, { color: 'error', dismissible: true });
    }

    /** What has just begun. It goes away by itself */
    public started(key: string, params: Params, see: () => void, action: string) {
        this.snackBar
            .open(this.text(key, params), this.text(action), { duration: 4000, dismissible: true })
            .onAction()
            .subscribe(() => see());
    }

    /** With a way back, or something else to do */
    public done(key: string, params: Params, undo: () => void, action = 'undo') {
        this.snackBar
            .open(this.text(key, params), this.text(action), { duration: WITH_ACTION, dismissible: true })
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
        const readable = Object.entries(params ?? {}).map(([name, value]) => [
            name,
            typeof value === 'number' ? formatNumber(value, this.locale) : value,
        ]);

        return this.transloco.translate<string>(key, Object.fromEntries(readable));
    }
}
