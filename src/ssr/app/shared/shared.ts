import { DatePipe } from '@angular/common';
import {
    afterNextRender,
    Component,
    computed,
    effect,
    inject,
    input,
    LOCALE_ID,
    signal,
    untracked,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { Title } from '@angular/platform-browser';
import { ActivatedRoute } from '@angular/router';

import { TranslocoPipe } from '@jsverse/transloco';

import { LlAlert } from '@litline/design/alert';
import { LlButton } from '@litline/design/button';
import { LlDialog } from '@litline/design/dialog';
import { LL_FORM_FIELD_DIRECTIVES } from '@litline/design/form-field';
import { LlIcon } from '@litline/design/icon';
import { LlInput, LlPasswordToggle } from '@litline/design/input';
import { LlProgressBar } from '@litline/design/progress-bar';

import { ShareFile } from '@package';

import { fileIcon } from '@common/functions/file-icon.function';
import { BytesPipe } from '@common/pipes/bytes.pipe';

import { isApp } from '../../../transfer/app/is-app.function';

import { DownloadButton } from '../files/components/download-button/download-button';
import { TransferCard } from '../transfers/components/transfer-card/transfer-card';
import { TRANSFER_SOURCE } from '../transfers/transfer-source.token';
import { TransfersStore, ZIP } from '../transfers/transfers.store';

import { ClaimDialog, IClaimDialogData } from './components/claim-dialog/claim-dialog';
import { PublicPage } from './components/public-page/public-page';
import { byFolder, firstOf } from './functions/by-folder.function';
import { zipName } from './functions/zip-name.function';
import { SharedStore } from './shared.store';

/** Files that are drawn at once: a link can have thousands */
const PAGE = 200;
/** Smaller ones end before there is anything to see */
const BIG = 32 * 1024 * 1024;
/** There is nothing to try in them yet */
const APPLE = /iPhone|iPad|Macintosh/;

/** What somebody sees when opening a link. Without an account */
@Component({
    selector: 'app-shared',
    imports: [
        ...LL_FORM_FIELD_DIRECTIVES,
        BytesPipe,
        DatePipe,
        DownloadButton,
        FormsModule,
        LlAlert,
        LlButton,
        LlIcon,
        LlInput,
        LlPasswordToggle,
        LlProgressBar,
        PublicPage,
        TransferCard,
        TranslocoPipe,
    ],
    // Downloads of its own: the ones of an account go with other permissions
    providers: [SharedStore, { provide: TRANSFER_SOURCE, useExisting: SharedStore }, TransfersStore],
    templateUrl: './shared.html',
    styleUrl: './shared.scss',
})
export class SharedPage {
    /** Of the link, in the address */
    public readonly id = input('');

    private readonly dialog = inject(LlDialog);
    private readonly locale = inject(LOCALE_ID);
    /** Only the browser knows it */
    private readonly secret = toSignal(inject(ActivatedRoute).fragment);
    private readonly here = signal(false);

    protected readonly store = inject(SharedStore);
    protected readonly transfers = inject(TransfersStore);
    protected readonly icon = fileIcon;
    protected readonly password = signal('');
    protected readonly entering = signal(false);
    protected readonly apple = signal(false);
    protected readonly shown = signal(PAGE);

    protected readonly size = computed(() => this.store.shared()?.files.reduce((sum, { size }) => sum + size, 0) ?? 0);
    /** The app saves its downloads without passing them through the page, and a ZIP is made in it */
    protected readonly zips = !isApp();
    protected readonly zip = computed(() => this.transfers.downloadOf(ZIP));
    protected readonly zipCard = computed(() => this.card({ id: ZIP }));
    private readonly folders = computed(() => byFolder(this.store.shared()?.files ?? [], this.locale));
    protected readonly visible = computed(() =>
        firstOf(this.folders(), this.shown()).map(({ path, files }) => ({
            path,
            files: files.map((file) => this.store.fileOf(file)),
        })),
    );
    /** What stops the downloads, if something does */
    protected readonly problem = computed(() => {
        const state = this.transfers.state();

        return state === 'offline' || state === 'unavailable' || state === 'blocked' ? state : undefined;
    });

    constructor() {
        const title = inject(Title);

        afterNextRender(() => {
            this.transfers.initGuest();
            this.apple.set(APPLE.test(navigator.userAgent));
            this.here.set(true);
        });
        // Another link can be pasted over this one
        effect(() => {
            const [id, secret] = [this.id(), this.secret()];

            if (this.here()) {
                untracked(() => void this.store.open(id, secret ?? ''));
            }
        });
        effect(() => {
            const shared = this.store.shared();

            // When it is closed, its name goes too
            title.setTitle(shared && this.store.state() === 'ready' ? `${shared.title} · Vitral` : 'Vitral');
        });
    }

    /** In the order they are seen */
    protected downloadAll() {
        const inOrder = (files: ShareFile[]) => byFolder(files, this.locale).flatMap((folder) => folder.files);
        const { title, files } = this.store.shared()!;

        this.transfers.downloadZip(zipName(title), inOrder(files), async () => inOrder(await this.store.refresh()));
    }

    protected more() {
        this.shown.update((count) => count + PAGE);
    }

    /** The big ones, and the ones that wait for a decision, say more than what fits in a button */
    protected card({ id }: Pick<ShareFile, 'id'>) {
        const item = this.transfers.downloadOf(id);

        if (!item || item === 'ended') {
            return undefined;
        }

        return item.size >= BIG || !['waiting', 'working', 'finishing'].includes(item.status) ? item : undefined;
    }

    protected async enter() {
        this.entering.set(true);
        await this.store.enter(this.password());
        this.entering.set(false);
    }

    protected claim() {
        this.dialog.open(ClaimDialog, {
            data: {
                files: this.store.shared()?.files,
                send: (claim) => this.store.claim(claim),
            } satisfies IClaimDialogData,
        });
    }
}
