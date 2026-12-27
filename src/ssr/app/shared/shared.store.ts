import { inject, Injectable, signal } from '@angular/core';

import { ClaimCreate, Download, Shared, ShareFile, VitralFile } from '@package';

import { CommonTokens } from '@common/common.tokens';

import { ITransferSource } from '../transfers/transfer-source.token';

/**
 * - `opening`: it is not known yet
 * - `password`: it asks for one
 * - `gone`: it does not exist, or not anymore. The API never says which
 * - `broken`: the API does not answer
 */
export type SharedState = 'opening' | 'password' | 'ready' | 'gone' | 'broken';

/** What a link does not say of its files is empty */
const toFile = ({ id, name, size, type }: ShareFile): VitralFile => ({
    id,
    name,
    size,
    type,
    createdAt: '',
    description: '',
    tagIds: [],
    ready: true,
    path: '',
    metadata: {},
    hasLocation: false,
});

/** A link that somebody opens, and the permissions to download what it has */
@Injectable()
export class SharedStore implements ITransferSource {
    /** Fewer than with an account: strangers share the room there is for all of them */
    public readonly connections = 8;
    public readonly inPlace = true;

    private readonly api = inject(CommonTokens.API);
    private readonly found = signal<Shared | undefined>(undefined);
    private readonly current = signal<SharedState>('opening');
    private readonly refused = signal<'wrong' | 'wait' | undefined>(undefined);

    private link = { id: '', secret: '' };
    private password?: string;
    private again?: Promise<Shared>;

    public readonly shared = this.found.asReadonly();
    public readonly state = this.current.asReadonly();
    /** Why the password was not good */
    public readonly failure = this.refused.asReadonly();

    public async open(id: string, secret: string) {
        this.link = { id, secret };
        this.password = undefined;
        this.found.set(undefined);
        this.current.set(id && secret ? 'opening' : 'gone');

        if (this.current() === 'opening') {
            await this.ask().catch(() => {});
        }
    }

    public async enter(password: string) {
        this.password = password;
        await this.ask().catch(() => {});
    }

    public retry() {
        return this.open(this.link.id, this.link.secret);
    }

    public claim(claim: Omit<ClaimCreate, 'secret'>) {
        const { id, secret } = this.link;

        return this.api.shared.claim(id, { ...claim, secret });
    }

    public async download(fileId: string): Promise<Download> {
        const file = toFile(this.found()!.files.find(({ id }) => id === fileId)!);

        return { ...(await this.withPass((pass) => this.api.shared.download(this.link.id, fileId, pass))), file };
    }

    public async downloads(fileIds: string[]) {
        return this.withPass((pass) => this.api.shared.downloads(this.link.id, { pass, fileIds }));
    }

    /** What the link has now */
    public async refresh() {
        return (await this.askOnce()).files;
    }

    public async connect(sdp: string) {
        return (await this.withPass((pass) => this.api.shared.connect(this.link.id, { pass, sdp }))).sdp;
    }

    public stunUrls() {
        return Promise.resolve(this.found()!.stunUrls);
    }

    public fileOf(file: ShareFile) {
        return toFile(file);
    }

    /** The pass gets old, and the link changes: opening it again says what there is now */
    private async withPass<T>(work: (pass: string) => Promise<T>): Promise<T> {
        try {
            return await work(this.found()!.pass);
        } catch (error) {
            if ((error as { status?: number }).status !== 404) {
                throw error;
            }

            return work((await this.askOnce()).pass);
        }
    }

    private askOnce() {
        return (this.again ??= this.ask().finally(() => (this.again = undefined)));
    }

    private async ask() {
        const { id, secret } = this.link;
        // It is the same visit, and it is not counted twice
        const pass = this.found()?.pass;

        this.refused.set(undefined);

        try {
            const shared = await this.api.shared.open(id, { secret, password: this.password, pass });

            this.found.set(shared);
            this.current.set('ready');

            return shared;
        } catch (error) {
            this.current.set(this.explain(error as { code?: string; status?: number }));
            throw error;
        }
    }

    private explain({ code, status }: { code?: string; status?: number }): SharedState {
        if (code === 'PASSWORD_NEEDED' || code === 'PASSWORD_WRONG' || code === 'TOO_MANY_ATTEMPTS') {
            this.refused.set(code === 'PASSWORD_WRONG' ? 'wrong' : code === 'TOO_MANY_ATTEMPTS' ? 'wait' : undefined);

            return 'password';
        }

        // An address that was cut when it was copied is not a valid one
        return status === 404 || status === 400 ? 'gone' : 'broken';
    }
}
