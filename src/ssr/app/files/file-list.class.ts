import { computed, signal } from '@angular/core';

import { FilePage, FilesQuery, VitralFile } from '@package';

import { inLanes } from '@common/functions/in-lanes.function';

export type Place = Pick<FilesQuery, 'folder' | 'in' | 'search'>;

/** Positions of the list. `to` is not one of them */
export interface IRange {
    from: number;
    to: number;
}

/** The ones that the API gives unless it is said */
export const PAGE = 100;
/** The most that it gives at once */
export const MOST = 1000;
/** Before knowing how many fit in the screen. The server never knows it */
const FIRST = 40;
/** Rows that are asked for before they are seen */
const AHEAD = 50;
/** Who drags the bar goes over thousands of files, and only wants the ones where it stops */
const PAUSE = 100;
const RETRY = 5000;

const pageOf = (index: number) => Math.floor(index / PAGE);
const pagesOf = ({ from, to }: IRange) =>
    Array.from({ length: Math.max(0, pageOf(to - 1) - pageOf(from) + 1) }, (_, index) => pageOf(from) + index);

/**
 * Files of a place, however many they are: it knows how many there are, and only has the pages that somebody has looked
 * at. When something changes only what is on the screen is asked for again
 */
export class FileList {
    private readonly pages = signal<ReadonlyMap<number, VitralFile[]>>(new Map());
    private readonly count = signal(0);
    private readonly range = signal<IRange>({ from: 0, to: FIRST });
    private readonly notThere = signal(false);

    private place: Place = {};
    /** The first that is seen. At the top there is none: what is new has to be seen */
    private first = 0;
    /** Pages that are on their way */
    private readonly coming = new Map<number, Promise<void>>();
    /** What was asked for before a change is not of use after it */
    private version = 0;
    private turn = 0;
    private shown = 0;
    private waiting?: ReturnType<typeof setTimeout>;

    /** An open one is always known, wherever it is in the list */
    public opened?: string;

    public readonly total = this.count.asReadonly();
    /** The ones that have to be drawn */
    public readonly seen = this.range.asReadonly();
    /** The folder has been deleted, or it never was */
    public readonly missing = this.notThere.asReadonly();
    /** Only the ones that have arrived, in their order */
    public readonly files = computed(() =>
        [...this.pages()].sort(([one], [other]) => one - other).flatMap(([, files]) => files),
    );
    /** Nobody has to be asked for the rest */
    public readonly whole = computed(() => this.files().length >= this.count());
    private readonly places = computed(
        () =>
            new Map(
                [...this.pages()].flatMap(([page, files]) =>
                    files.map(({ id }, index) => [id, page * PAGE + index] as const),
                ),
            ),
    );

    constructor(
        private readonly ask: (query: FilesQuery) => Promise<FilePage | undefined>,
        /** The list is not the one that was here */
        private readonly changed: () => void,
    ) {}

    /** Another place, from its beginning or from the page of the file that is open */
    public enter(place: Place, page: FilePage | undefined, opened?: string) {
        this.place = place;
        this.opened = opened;
        this.first = 0;
        this.shown = ++this.turn;
        this.publish(page, new Map(page && [[pageOf(page.offset ?? 0), page.data]]));

        const index = this.indexOf(opened) ?? 0;
        const from = Math.max(0, index - FIRST / 2);

        this.range.set({ from, to: Math.min(this.count(), from + FIRST) });
    }

    public at(index: number): VitralFile | undefined {
        return this.pages().get(pageOf(index))?.[index % PAGE];
    }

    /** Only of the ones that have arrived */
    public indexOf(id: string | undefined) {
        return id === undefined ? undefined : this.places().get(id);
    }

    public find(id: string | undefined) {
        const index = this.indexOf(id);

        return index === undefined ? undefined : this.at(index);
    }

    /** Where the user is. What is not known yet is asked for */
    public see(range: IRange, first: number) {
        const { from, to } = this.range();

        this.first = first;

        if (from !== range.from || to !== range.to) {
            this.range.set(range);
        }

        this.waiting ??= setTimeout(() => {
            this.waiting = undefined;
            this.bringSeen();
        }, PAUSE);
    }

    /** From one to the other, both included */
    public async between(one: number, other: number) {
        const range = { from: Math.min(one, other), to: Math.max(one, other) + 1 };

        await inLanes(pagesOf(range), (page) => this.bring(page));

        return Array.from({ length: range.to - range.from }, (_, index) => this.at(range.from + index)).filter(
            (file) => !!file,
        );
    }

    /** All of them, also the ones that nobody has looked at */
    public async everything() {
        const { place } = this;
        const files: VitralFile[] = [];

        for (let after: string | undefined, more = true; more; more = !!after) {
            const page = await this.ask({ ...place, limit: MOST, after });

            files.push(...(page?.data ?? []));
            after = page?.next;
        }

        return files;
    }

    /** After something changed. The user goes on seeing the same files, although there are new ones above */
    public async reload() {
        const { place, first, opened } = this;
        const turn = ++this.turn;
        const anchor = first ? this.at(first)?.id : undefined;
        const at = pageOf(anchor ? first : this.range().from);
        const main = await this.ask({ ...place, ...(at && { offset: at * PAGE }), ...(anchor && { around: anchor }) });
        const pages = new Map<number, VitralFile[]>();
        let moved = 0;

        if (main) {
            const page = pageOf(main.offset ?? 0);
            const index = main.data.findIndex(({ id }) => id === anchor);

            pages.set(page, main.data);
            moved = index < 0 ? 0 : page * PAGE + index - first;
            const total = this.totalOf(main);
            const left = pagesOf(this.within(this.range(), moved, total)).filter((one) => !pages.has(one));

            await inLanes(left, async (one) => {
                pages.set(one, (await this.ask({ ...place, offset: one * PAGE }))?.data ?? []);
            });

            if (opened && ![...pages.values()].flat().some(({ id }) => id === opened)) {
                const around = await this.ask({ ...place, around: opened });

                if (around?.data.some(({ id }) => id === opened)) {
                    pages.set(pageOf(around.offset ?? 0), around.data);
                }
            }
        }

        // The user went to another place meanwhile, or something newer is already here
        if (place !== this.place || turn < this.shown) {
            return;
        }

        this.shown = turn;
        this.publish(main, pages);
        this.first = this.first && Math.max(0, this.first + moved);
        // It may have moved since it was asked
        this.range.set(this.within(this.range(), moved, this.count()));
        this.bringSeen();
    }

    private publish(page: FilePage | undefined, pages: Map<number, VitralFile[]>) {
        this.version++;
        this.coming.clear();
        this.pages.set(pages);
        this.count.set(page ? this.totalOf(page) : 0);
        this.notThere.set(!page);
    }

    private totalOf({ total, offset = 0, data }: FilePage) {
        return total ?? offset + data.length;
    }

    /** The same ones, in their new position. When there are fewer, the last ones */
    private within({ from, to }: IRange, moved: number, total: number): IRange {
        const length = Math.max(to - from, FIRST);
        const start = Math.max(0, Math.min(from + moved, total - length));

        return { from: start, to: Math.min(total, start + length) };
    }

    private bringSeen() {
        const { from, to } = this.range();
        const { version } = this;
        const wanted = pagesOf({ from: Math.max(0, from - AHEAD), to: Math.min(this.count(), to + AHEAD) });

        Promise.all(wanted.map((page) => this.bring(page))).catch(() => {
            // Without it they would be empty rows for ever
            setTimeout(() => version === this.version && this.bringSeen(), RETRY);
        });
    }

    private bring(page: number): Promise<void> {
        if (this.pages().has(page)) {
            return Promise.resolve();
        }

        const known = this.coming.get(page);

        if (known) {
            return known;
        }

        const { version } = this;
        const work = this.ask({ ...this.place, offset: page * PAGE })
            .then((found) => {
                if (version !== this.version || !found) {
                    return;
                }

                this.pages.update((pages) => new Map(pages).set(page, found.data));

                // The positions of the rest are not the ones they were
                if (found.total !== undefined && found.total !== this.count()) {
                    this.changed();
                }
            })
            .finally(() => version === this.version && this.coming.delete(page));

        this.coming.set(page, work);

        return work;
    }
}
