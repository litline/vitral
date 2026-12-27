import { DialogRef } from '@angular/cdk/dialog';
import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';

import { TranslocoPipe } from '@jsverse/transloco';

import { LlAlert } from '@litline/design/alert';
import { LlButton } from '@litline/design/button';
import { LlCheckbox } from '@litline/design/checkbox';
import { LlCopyButton } from '@litline/design/clipboard';
import { LlOption } from '@litline/design/core';
import { LL_DIALOG, LL_DIALOG_DATA } from '@litline/design/dialog';
import { LL_FORM_FIELD_DIRECTIVES } from '@litline/design/form-field';
import { LlInput } from '@litline/design/input';
import { LL_RADIO } from '@litline/design/radio';
import { LlSelect } from '@litline/design/select';

import { ClaimCreate, ClaimReceipt, ShareFile } from '@package';

export interface IClaimDialogData {
    /** Nothing: whoever claims does not know the password */
    files?: ShareFile[];
    send(claim: Omit<ClaimCreate, 'secret'>): Promise<ClaimReceipt>;
}

/** With more, choosing them one by one is of no use: they can be said in the text */
const MAX_TO_CHOOSE = 200;

/** Says that something of a link can not be there. It ends with the address where the answer will be */
@Component({
    selector: 'app-claim-dialog',
    imports: [
        ...LL_DIALOG,
        ...LL_FORM_FIELD_DIRECTIVES,
        ...LL_RADIO,
        FormsModule,
        LlAlert,
        LlButton,
        LlCheckbox,
        LlCopyButton,
        LlInput,
        LlOption,
        LlSelect,
        TranslocoPipe,
    ],
    templateUrl: './claim-dialog.html',
    styles: `
        p {
            margin: 0;
        }

        ll-radio-group {
            display: grid;
            gap: 4px;
        }
    `,
})
export class ClaimDialog {
    protected readonly ref = inject<DialogRef<void>>(DialogRef);

    private readonly data = inject<IClaimDialogData>(LL_DIALOG_DATA);

    protected readonly files = (this.data.files?.length ?? 0) <= MAX_TO_CHOOSE ? (this.data.files ?? []) : [];
    protected readonly reason = signal<ClaimCreate['reason']>('copyright');
    protected readonly name = signal('');
    protected readonly email = signal('');
    protected readonly work = signal('');
    protected readonly text = signal('');
    protected readonly chosen = signal<string[]>([]);
    protected readonly truthful = signal(false);
    protected readonly failure = signal('');
    protected readonly sending = signal(false);
    protected readonly receipt = signal('');

    protected async send() {
        const [name, email, work] = [this.name(), this.email(), this.work()].map((text) => text.trim());

        this.sending.set(true);
        this.failure.set('');

        try {
            const { url } = await this.data.send({
                reason: this.reason(),
                ...(name && { name }),
                ...(email && { email }),
                ...(work && this.reason() === 'copyright' && { work }),
                ...(this.chosen().length && { fileIds: this.chosen() }),
                text: this.text().trim(),
                truthful: true,
            });

            this.receipt.set(url);
        } catch (error) {
            const { status } = error as { status?: number };

            this.failure.set(status === 429 ? 'shared.claim.many' : status === 404 ? 'shared.claim.gone' : 'error');
        }

        this.sending.set(false);
    }
}
