import { DatePipe } from '@angular/common';
import { Component, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';

import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';

import { LcButton, LcIconButton } from '@xutyxd/lucernario/button';
import { LC_CARD } from '@xutyxd/lucernario/card';
import { LcDialog } from '@xutyxd/lucernario/dialog';
import { LcDroppedFile, LcDropTarget } from '@xutyxd/lucernario/dropzone';
import { LcIcon } from '@xutyxd/lucernario/icon';
import { LC_MENU } from '@xutyxd/lucernario/menu';
import { LcMeter } from '@xutyxd/lucernario/meter';
import { LcSnackBar } from '@xutyxd/lucernario/snackbar';
import { LC_TABLE } from '@xutyxd/lucernario/table';

import { VitralFile } from '@package';

import { fileIcon } from '@common/functions/file-icon.function';
import { BytesPipe } from '@common/pipes/bytes.pipe';
import { SessionStore } from '@common/stores/session.store';

import { TransferList } from '../transfers/components/transfer-list/transfer-list';
import { TransfersStore } from '../transfers/transfers.store';

import { FilesStore } from './files.store';

/** The files of the user, what is moving and how much space is left */
@Component({
    selector: 'app-files',
    imports: [
        ...LC_CARD,
        ...LC_MENU,
        ...LC_TABLE,
        BytesPipe,
        DatePipe,
        LcButton,
        LcDropTarget,
        LcIcon,
        LcIconButton,
        LcMeter,
        TransferList,
        TranslocoPipe,
    ],
    templateUrl: './files.html',
    styleUrl: './files.scss',
})
export class Files {
    private readonly dialog = inject(LcDialog);
    private readonly snackBar = inject(LcSnackBar);
    private readonly transloco = inject(TranslocoService);

    protected readonly store = inject(FilesStore);
    protected readonly session = inject(SessionStore);
    protected readonly transfers = inject(TransfersStore);
    protected readonly columns = ['name', 'date', 'size', 'actions'];
    protected readonly icon = fileIcon;
    protected readonly loading = signal(false);
    protected readonly trackById = (_: number, { id }: VitralFile) => id;

    protected drop(files: LcDroppedFile[]) {
        this.transfers.upload(files.map(({ file }) => file));
    }

    protected choose({ target }: Event) {
        const input = target as HTMLInputElement;

        this.transfers.upload([...(input.files ?? [])]);
        // Choosing the same one again is also a change
        input.value = '';
    }

    protected async delete(file: VitralFile) {
        const accepted = await firstValueFrom(
            this.dialog.confirm({
                title: this.text('files.delete.title'),
                message: this.text('files.delete.text', { name: file.name }),
                confirmText: this.text('files.delete.confirm'),
                cancelText: this.text('files.delete.cancel'),
                color: 'error',
            }),
            { defaultValue: false },
        );

        if (accepted) {
            await this.attempt(() => this.store.delete(file));
        }
    }

    protected cancelUpload(id: string) {
        return this.attempt(() => this.store.cancelUpload(id));
    }

    protected async more() {
        this.loading.set(true);
        await this.attempt(() => this.store.loadMore());
        this.loading.set(false);
    }

    private async attempt(work: () => Promise<void>) {
        try {
            await work();
            await this.session.refresh();
        } catch {
            this.snackBar.open(this.text('error'), undefined, { color: 'error' });
        }
    }

    private text(key: string, params?: Record<string, string>) {
        return this.transloco.translate(key, params);
    }
}
