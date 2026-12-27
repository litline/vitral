import { inject, Injectable, signal } from '@angular/core';

import { Share, ShareCreate, ShareFilesUpdate, ShareTarget, ShareUpdate } from '@package';

import { CommonTokens } from '@common/common.tokens';
import { inLanes } from '@common/functions/in-lanes.function';
import { onceRendered } from '@common/functions/once-rendered.function';

/** What to do with some files: into the link, out of it, or in it although they left the folder */
export type FileChange = keyof ShareFilesUpdate;

/** The most files that the API takes in one request */
const BATCH = 1000;

/** Links of the user */
@Injectable({ providedIn: 'root' })
export class SharesStore {
    private readonly api = inject(CommonTokens.API);
    private readonly loaded = signal<Share[]>([]);
    private readonly changes = signal(0);
    private readonly first = onceRendered('SHARES', () => this.api.shares.list());

    /** The newest first */
    public readonly shares = this.loaded.asReadonly();
    /** It changes when what was asked before may not be true */
    public readonly version = this.changes.asReadonly();

    public async load() {
        this.loaded.set(await this.first());
    }

    /** The ones that open and have this file */
    public withFile(id: string) {
        return this.api.shares.list(id);
    }

    public check(target: ShareTarget) {
        return this.api.shares.check(target);
    }

    public filesOf({ id }: Share) {
        return this.api.shares.files(id);
    }

    public async create(share: ShareCreate) {
        const created = await this.api.shares.create(share);

        this.loaded.update((shares) => [created, ...shares]);
        this.changes.update((version) => version + 1);

        return created;
    }

    public update({ id }: Share, changes: ShareUpdate) {
        return this.change(() => this.api.shares.update(id, changes));
    }

    /** For ever */
    public close({ id }: Share) {
        return this.change(() => this.api.shares.close(id));
    }

    /** How its folder has changed since it was created */
    public changesOf({ id }: Share) {
        return this.api.shares.changes(id);
    }

    public updateFiles({ id }: Share, change: FileChange, fileIds: string[]) {
        return this.change(async () => {
            for (let index = 0; index < fileIds.length; index += BATCH) {
                await this.api.shares.updateFiles(id, { [change]: fileIds.slice(index, index + BATCH) });
            }
        });
    }

    /** For ever: these files no longer say where they were made. `tell` is called with each one */
    public removeLocations(fileIds: string[], tell: () => void) {
        return inLanes(fileIds, async (id) => {
            await this.api.files.removeLocation(id);
            tell();
        });
    }

    private async change(work: () => Promise<void>) {
        await work();
        this.loaded.set(await this.api.shares.list());
        this.changes.update((version) => version + 1);
    }
}
