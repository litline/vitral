import { Channel, invoke } from '@tauri-apps/api/core';

import { NodeAccess } from '../../package';

import { IConnection, IPartRequest, IPartSource, IPartTarget } from '../browser/connection.interface';
import { ConnectionBlockedError, ConnectionLostError, PartError } from '../browser/errors';
import { IPicked as IPickedFiles, IPickedFile } from '../browser/picker/picked-file.interface';
import { IDownloadStore, NotSavedError } from '../browser/stores/download-store.interface';
import { ITransferView } from '../browser/transfer.class';
import { TransferErrorCode } from '../protocol/messages.type';

import { NativeFile } from './native-file.class';
import { IChosen, ILinkState, INativeRoot, IPicked } from './native.types';
import { NoticeWords, TransferNotice } from './transfer-notice.class';

/** Phones do not draw it more often */
const TELL = 1000;

const toError = (error: unknown) => {
    const { code } = (error ?? {}) as { code?: string };

    switch (code) {
        case 'LOST':
            return new ConnectionLostError();
        case 'BLOCKED':
            return new ConnectionBlockedError();
        case 'UNREADABLE':
            return new DOMException('It can not be read', 'NotReadableError');
        case 'NOT_SAVED':
            return new NotSavedError('It can not be saved');
        default:
            return code ? new PartError(code as TransferErrorCode) : (error as Error);
    }
};

async function call<T>(command: string, values?: Record<string, unknown>): Promise<T> {
    try {
        return await invoke<T>(command, values);
    } catch (error) {
        throw toError(error);
    }
}

/** One part at a time, as the ones of the browser. All of them share the same connection, which the app has */
class NativeConnection implements IConnection {
    private readonly lane = crypto.randomUUID();
    private busy = false;
    private closed = false;

    constructor(private readonly onState: (state: ILinkState) => void) {}

    public get(): never {
        throw new Error('In the app the parts do not pass through the page');
    }

    public put(): never {
        return this.get();
    }

    public sendFile({ token, part, onBytes }: IPartRequest, { file, offset, length, patches }: IPartSource) {
        const place = { token, part, file: (file as NativeFile).id, offset, length };

        return this.move('put', onBytes, {
            place,
            patches: patches
                .filter((patch) => patch.offset < offset + length && patch.offset + patch.bytes.length > offset)
                .map((patch) => ({ offset: patch.offset, bytes: [...patch.bytes] })),
        });
    }

    public saveFile({ token, part, onBytes }: IPartRequest, { store, offset, length }: IPartTarget) {
        return this.move('get', onBytes, { place: { token, part, file: store.id, offset, length } });
    }

    public async roundTrip() {
        const state = await call<ILinkState>('link');

        this.onState(state);

        return state.roundTrip ?? undefined;
    }

    public close() {
        this.closed = true;

        if (this.busy) {
            void call('cancel', { lane: this.lane }).catch(() => {});
        }
    }

    private async move(command: 'get' | 'put', onBytes: (bytes: number) => void, values: Record<string, unknown>) {
        if (this.closed) {
            throw new ConnectionLostError();
        }

        this.busy = true;

        try {
            await call(command, { ...values, lane: this.lane, moved: new Channel<number>(onBytes) });
        } finally {
            this.busy = false;
        }
    }
}

/** A file in the folder of downloads, with another name until it is whole */
class NativeStore implements IDownloadStore {
    constructor(
        public readonly id: string,
        private readonly size: number,
        private readonly onSaved: (id: string, name: string) => void,
    ) {}

    public write(): never {
        throw new Error('In the app the parts do not pass through the page');
    }

    public async finish() {
        this.onSaved(this.id, await call<string>('finish', { target: this.id, size: this.size }));
    }

    public discard() {
        return call<void>('discard', { target: this.id });
    }
}

/** What the app does better than a browser: how the parts move, and the files of the device */
export class NativeApp {
    private device?: Promise<string>;
    private connecting?: Promise<void>;
    private readonly notice = new TransferNotice();
    private told?: { at: number; going: boolean };

    /** `direct` changes: without a relay it goes much faster */
    public onDirect: (direct: boolean) => void = () => {};
    public onSaved: (id: string, name: string) => void = () => {};

    constructor(
        private readonly access: (device: string) => Promise<NodeAccess>,
        private readonly words: NoticeWords = (key) => key,
    ) {}

    public async open(): Promise<IConnection> {
        await (this.connecting ??= this.connect().finally(() => (this.connecting = undefined)));

        return new NativeConnection((state) => this.tell(state));
    }

    /** Nothing when the user changes its mind */
    public async pick(folder: boolean): Promise<IPickedFiles | undefined> {
        const chosen = await call<IChosen | null>('pick', { folder });

        return chosen ? this.toFiles(chosen) : undefined;
    }

    /** A phone goes on with the transfers while the user does something else, and tells how they go. Only for phones */
    public follow(items: ITransferView[]) {
        const notice = this.notice.read(items, this.words);
        const going = notice?.percent !== undefined;

        if (notice === undefined || (going && this.told?.going && Date.now() - this.told.at < TELL)) {
            return;
        }

        this.told = { at: Date.now(), going };
        void call('background', { notice }).catch(() => {});
    }

    /** The bars of a phone are around the page */
    public paint(dark: boolean) {
        void call('theme', { dark }).catch(() => {});
    }

    /** The page forgets what has arrived */
    public arrived(view: ITransferView) {
        this.notice.arrived(view);
    }

    /** What is dropped in the window or shared by another application, from now on. Only for the last one that asks */
    public onDrop(listener: (picked: IPickedFiles) => void) {
        return call<void>('on_drop', { chosen: new Channel<IChosen>((chosen) => listener(this.toFiles(chosen))) });
    }

    public async openAgain(roots: INativeRoot[]): Promise<IPickedFile[]> {
        const files = await call<IPicked[]>('open_again', { roots: roots.map(({ root }) => root) });

        return files.map((file) => this.toFile(file));
    }

    public async createStore(name: string, size: number): Promise<IDownloadStore> {
        return this.store(await call<string>('create', { name }), size);
    }

    /** One of another visit. It fails when it is not there anymore */
    public async openStore(id: string, size: number): Promise<IDownloadStore> {
        await call('resume', { target: id });

        return this.store(id, size);
    }

    public removeStore(id: string) {
        return call<void>('discard', { target: id });
    }

    /** Deletes what another visit left, except this */
    public clean(keep: string[]) {
        return call<void>('clean', { keep });
    }

    /** Opens the folder where a download is */
    public reveal(id: string) {
        return call<void>('reveal', { target: id });
    }

    private async connect() {
        const state = await call<ILinkState>('link');

        if (!state.alive) {
            const { ticket, ...node } = await this.access(await (this.device ??= call<string>('device')));

            await call('connect', { node, ticket });
            this.tell(await call<ILinkState>('link'));
        }
    }

    private tell({ alive, direct }: ILinkState) {
        if (alive) {
            this.onDirect(direct);
        }
    }

    private store(id: string, size: number) {
        return new NativeStore(id, size, (saved, name) => this.onSaved(saved, name));
    }

    private toFiles({ roots, files }: IChosen): IPickedFiles {
        return { files: files.map((file) => this.toFile(file)), handles: roots.map((root) => ({ root })) };
    }

    private toFile(picked: IPicked): IPickedFile {
        const read = (file: string, offset: number, length: number) =>
            call<ArrayBuffer>('read', { file, offset, length });

        return { file: new NativeFile(picked, read), path: picked.path };
    }
}
