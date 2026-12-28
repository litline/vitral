import { computed, signal } from '@angular/core';

import { VitralFile } from '@package';

import { FileList } from './file-list.class';

/** Files that are chosen to do something with all of them. They do not have to be on the screen */
export class FileSelection {
    private readonly chosen = signal<ReadonlyMap<string, VitralFile>>(new Map());
    private readonly working = signal(false);
    /** Where a whole piece begins */
    private last?: string;
    /** Something else was chosen while all of them were arriving */
    private turn = 0;

    /** As they are now, if it is known */
    public readonly files = computed(() => [...this.chosen().values()].map((file) => this.list.find(file.id) ?? file));
    public readonly count = computed(() => this.chosen().size);
    public readonly all = computed(() => !!this.count() && this.count() >= this.list.total());
    /** Thousands of files take a moment */
    public readonly gathering = this.working.asReadonly();

    constructor(private readonly list: FileList) {}

    public has(id: string) {
        return this.chosen().has(id);
    }

    public toggle(file: VitralFile) {
        const next = new Map(this.chosen());

        if (!next.delete(file.id)) {
            next.set(file.id, file);
        }

        this.last = file.id;
        this.set(next);
    }

    /** With everything between the last one and this one */
    public async reach(file: VitralFile) {
        const [from, to] = [this.list.indexOf(this.last), this.list.indexOf(file.id)];

        if (from === undefined || to === undefined || from === to) {
            this.toggle(file);
            return;
        }

        this.last = file.id;
        await this.gather(() => this.list.between(from, to), this.chosen());
    }

    /** Every file of the place, not only the ones that have been seen. Or none */
    public async toggleAll() {
        if (this.all()) {
            this.clear();
        } else if (this.list.whole()) {
            this.set(new Map(this.list.files().map((file) => [file.id, file])));
        } else {
            await this.gather(() => this.list.everything());
        }
    }

    public clear() {
        this.set(new Map());
    }

    /** They are done, and they may not be here anymore */
    public drop(files: VitralFile[]) {
        const next = new Map(this.chosen());

        files.forEach(({ id }) => next.delete(id));
        this.set(next);
    }

    private async gather(bring: () => Promise<VitralFile[]>, before?: ReadonlyMap<string, VitralFile>) {
        const turn = ++this.turn;

        this.working.set(true);

        try {
            const files = await bring();

            if (turn === this.turn) {
                this.set(new Map([...(before ?? []), ...files.map((file) => [file.id, file] as const)]));
            }
        } finally {
            // Another one may have begun
            if (turn === this.turn) {
                this.working.set(false);
            }
        }
    }

    private set(files: ReadonlyMap<string, VitralFile>) {
        this.turn++;
        this.working.set(false);
        this.chosen.set(files);
    }
}
