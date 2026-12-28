import { DatePipe, DecimalPipe } from '@angular/common';
import {
    afterNextRender,
    afterRenderEffect,
    Component,
    computed,
    DestroyRef,
    ElementRef,
    inject,
    input,
    output,
    signal,
} from '@angular/core';

import { TranslocoPipe } from '@jsverse/transloco';

import { LlButton, LlIconButton } from '@litline/design/button';
import { LlCheckbox } from '@litline/design/checkbox';
import { LlIcon } from '@litline/design/icon';
import { LL_TABLE } from '@litline/design/table';
import { LlTag, LlTagSet } from '@litline/design/tag';

import { VitralFile } from '@package';

import { fileIcon } from '@common/functions/file-icon.function';
import { BytesPipe } from '@common/pipes/bytes.pipe';
import { FeedbackService } from '@common/services/feedback.service';
import { SessionStore } from '@common/stores/session.store';

import { LibraryStore } from '../../../library/library.store';

import { FilesStore } from '../../files.store';
import { scrollerOf } from '../../functions/scroller-of.function';

import { DownloadButton } from '../download-button/download-button';

/** Position in the list, and its file when it has arrived */
interface IRow {
    index: number;
    file?: VitralFile;
}

/** Until one is measured. All of them are equally high: that is how it knows where each one is */
const HEIGHT = 68;
/** Drawn before they are seen, and how many have to pass to draw others */
const MARGIN = 20;
const STEP = 10;
/** What may be over the list: the buttons of the selection */
const COVERED = 72;

/**
 * Files with their tags. What is chosen can be changed at once. There can be thousands: only the rows that are seen are in
 * the page, and the rest is empty room, so the bar of the screen says where the user is
 */
@Component({
    selector: 'app-file-table',
    imports: [
        ...LL_TABLE,
        BytesPipe,
        DatePipe,
        DecimalPipe,
        DownloadButton,
        LlButton,
        LlCheckbox,
        LlIcon,
        LlIconButton,
        LlTag,
        LlTagSet,
        TranslocoPipe,
    ],
    templateUrl: './file-table.html',
    styleUrl: './file-table.scss',
})
export class FileTable {
    /** There they can only go back, or be deleted for ever */
    public readonly trash = input(false);
    /** The one that is open */
    public readonly current = input<string>();

    /** Only one, to see what it is */
    public readonly opened = output<VitralFile>();
    public readonly edited = output<VitralFile[]>();
    public readonly shared = output<VitralFile[]>();
    public readonly trashed = output<VitralFile[]>();
    public readonly restored = output<VitralFile[]>();
    public readonly deleted = output<VitralFile>();

    private readonly feedback = inject(FeedbackService);
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    private readonly session = inject(SessionStore);
    protected readonly library = inject(LibraryStore);
    protected readonly list = inject(FilesStore).list;
    protected readonly selection = inject(FilesStore).selection;
    protected readonly columns = ['select', 'name', 'date', 'size', 'actions'];
    protected readonly icon = fileIcon;
    protected readonly trackBy = (_: number, { index, file }: IRow) => file?.id ?? index;

    private readonly height = signal(HEIGHT);
    /** Of the row with the names of the columns */
    private readonly header = signal(0);
    protected readonly rows = computed(() => {
        const { from, to } = this.list.seen();

        return Array.from({ length: to - from }, (_, index): IRow => ({
            index: from + index,
            file: this.list.at(from + index),
        }));
    });
    protected readonly above = computed(() => this.list.seen().from * this.height());
    /**
     * Of the whole list, whatever is drawn: if it changed with the rows, the engine of the app in Linux would take the user
     * to another place for a moment without them
     */
    protected readonly whole = computed(() => this.header() + this.list.total() * this.height());

    /** What is not prepared yet is not shared */
    protected readonly shareable = computed(
        () => this.session.canShare() && this.selection.files().every(({ ready }) => ready),
    );
    /** With the key of capital letters: everything up to this one */
    private piece = false;
    private scroller?: HTMLElement;

    constructor() {
        const destroyed = inject(DestroyRef);

        afterNextRender(() => {
            const look = () => this.look();
            const sizes = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(look);

            this.scroller = scrollerOf(this.host);
            this.scroller?.addEventListener('scroll', look, { passive: true });
            sizes?.observe(this.host);

            if (this.scroller) {
                sizes?.observe(this.scroller);
            }

            destroyed.onDestroy(() => {
                this.scroller?.removeEventListener('scroll', look);
                sizes?.disconnect();
            });
        });
        // The size of the letters, or another width, can change it
        afterRenderEffect(() => {
            this.rows();
            this.measure();
        });
    }

    /** Moves the screen only if the file is not in it */
    public reveal(index: number) {
        const scroller = scrollerOf(this.host);
        const start = this.start();

        if (!scroller || start === undefined) {
            return;
        }

        const { top, bottom } = scroller.getBoundingClientRect();
        const row = start + index * this.height();

        if (row < top + COVERED) {
            scroller.scrollTop += row - top - COVERED;
        } else if (row + this.height() > bottom) {
            scroller.scrollTop += row + this.height() - bottom;
        }
    }

    protected press(event: MouseEvent) {
        this.piece = event.shiftKey;

        // The browser would select the text up to here
        if (this.piece) {
            event.preventDefault();
        }
    }

    protected toggle(file: VitralFile) {
        const { piece } = this;

        // The next one can be with the keyboard
        this.piece = false;

        if (piece) {
            void this.feedback.attempt(() => this.selection.reach(file));
        } else {
            this.selection.toggle(file);
        }
    }

    protected toggleAll() {
        void this.feedback.attempt(() => this.selection.toggleAll());
    }

    private measure() {
        const heightOf = (row: string) => this.host.querySelector(row)?.getBoundingClientRect().height;
        const height = heightOf('tr[ll-row]');

        this.header.set(heightOf('tr[ll-header-row]') ?? 0);

        if (height && Math.abs(height - this.height()) > 0.01) {
            this.height.set(height);
        }
    }

    /** Where the first file is, or would be, in the window */
    private start() {
        return this.host.querySelector('tr[ll-header-row]')?.getBoundingClientRect().bottom;
    }

    /** Which rows have to be drawn */
    private look() {
        const { scroller } = this;
        const start = this.start();

        // It is not on the screen
        if (!scroller?.clientHeight || start === undefined) {
            return;
        }

        this.measure();

        const { top, bottom } = scroller.getBoundingClientRect();
        const total = this.list.total();
        const position = (place: number) => Math.max(0, Math.min(total, Math.floor((place - start) / this.height())));
        const first = position(top);

        this.list.see(
            {
                from: Math.max(0, Math.floor((first - MARGIN) / STEP) * STEP),
                to: Math.min(total, Math.ceil((position(bottom) + MARGIN) / STEP) * STEP),
            },
            first,
        );
    }
}
