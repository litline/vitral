import { computed, effect, inject, Injectable, Injector, signal, untracked } from '@angular/core';
import { Subject } from 'rxjs';

import { Upload, VitralFile } from '@package';

import { isApp, isPhoneApp } from '../../../transfer/app/is-app.function';
import type { NativeApp } from '../../../transfer/app/native-app.class';
import { INativeRoot, isRoot } from '../../../transfer/app/native.types';
import { IConnection } from '../../../transfer/browser/connection.interface';
import { Doors } from '../../../transfer/browser/doors.class';
import { DownloadTransfer } from '../../../transfer/browser/download-transfer.class';
import { IDownloadRecord, IUploadRecord } from '../../../transfer/browser/memory/memory-record.type';
import { TransferMemory } from '../../../transfer/browser/memory/transfer-memory.class';
import { Pace } from '../../../transfer/browser/pace.class';
import { PartQueue, QueueState } from '../../../transfer/browser/part-queue.class';
import { factsOf, fileKey } from '../../../transfer/browser/picker/file-key.function';
import { openAgain } from '../../../transfer/browser/picker/pick.function';
import { IPicked, IPickedFile, Remembered } from '../../../transfer/browser/picker/picked-file.interface';
import { RtcConnection } from '../../../transfer/browser/rtc-connection.class';
import { DiskStore } from '../../../transfer/browser/stores/disk-store.class';
import { IDownloadStore } from '../../../transfer/browser/stores/download-store.interface';
import { MemoryStore } from '../../../transfer/browser/stores/memory-store.class';
import { PrivateStore } from '../../../transfer/browser/stores/private-store.class';
import { StreamStore } from '../../../transfer/browser/stores/stream-store.class';
import { ISavedAs, StoredTransfer } from '../../../transfer/browser/stored-transfer.class';
import { ITransferView, Transfer } from '../../../transfer/browser/transfer.class';
import { IUploadPlan, IUploadSource, UploadTransfer } from '../../../transfer/browser/upload-transfer.class';
import { IZipSource, ZipTransfer } from '../../../transfer/browser/zip-transfer.class';

import { TranslocoService } from '@jsverse/transloco';

import { LlTheme } from '@litline/design/core';

import { CommonTokens } from '@common/common.tokens';
import { inLanes } from '@common/functions/in-lanes.function';
import { SessionStore } from '@common/stores/session.store';

import { IBatchView, UploadBatch } from './upload-batch.class';
import { uploadKey } from './upload-key.function';
import { TRANSFER_SOURCE } from './transfer-source.token';
import { createPrivateWorker } from './create-private-worker.function';

export interface ITransferItem extends ITransferView {
    /** Bytes per second */
    speed: number;
    /** The one of Vitral, in a download. `ZIP` when it is many of them */
    file?: string;
    /** Folders where it is in the device, in an upload */
    path?: string;
    /** Its turn has arrived, although it may still be asking the API */
    started: boolean;
    /** It is seen with the ones that were chosen with it */
    batch?: string;
}

/** What has already ended in this visit */
export interface IFinished extends Pick<ITransferView, 'id' | 'kind' | 'name' | 'size'> {
    at: number;
    /** Files, when they were many at once */
    count?: number;
    /** Only in the app: which one it is there, to open it */
    target?: string;
}

/** In `downloadOf`, the one that has all the files */
export const ZIP = 'zip';

/** Up to here a download fits in the memory of any phone */
const SMALL = 64 * 1024 * 1024;
/** The rest wait: with hundreds of files, each one asks the API for something */
const MAX_AT_ONCE = 3;
const REFRESH = 250;
/** With more, the screen does not follow every change */
const MANY = 100;
/** Files that say what they are at the same time */
const READERS = 4;
/** How often it is written what is left, for another visit */
const REMEMBER = 1500;
/** The API takes a hundred */
const ASK = 100;

/** Of what has ended */
const HISTORY = 200;

/** How long it is seen that a download has ended. A small one would be over before anybody notices it */
const JUST_NOW = 3000;

const RUNNING: ITransferView['status'][] = ['waiting', 'working', 'finishing'];

interface IMeter {
    speed: number;
    measured: { at: number; bytes: number };
}

interface IEntry extends IMeter {
    transfer: Transfer;
}

function measure(meter: IMeter, bytes: number, moving: boolean, now: number) {
    const seconds = (now - meter.measured.at) / 1000;

    if (!moving) {
        meter.speed = 0;
        meter.measured = { at: now, bytes };
    } else if (seconds >= 1) {
        // A part that is tried again takes bytes away
        const speed = Math.max(0, bytes - meter.measured.bytes) / seconds;

        meter.speed = meter.speed ? meter.speed * 0.7 + speed * 0.3 : speed;
        meter.speed = meter.speed < 1000 ? 0 : meter.speed;
        meter.measured = { at: now, bytes };
    }

    return meter.speed;
}

/** Uploads and downloads of this page. They go on while the user moves through the screens */
@Injectable({ providedIn: 'root' })
export class TransfersStore {
    private readonly api = inject(CommonTokens.API);
    private readonly session = inject(SessionStore);
    private readonly source = inject(TRANSFER_SOURCE);
    private readonly injector = inject(Injector);
    private readonly transloco = inject(TranslocoService);
    private readonly theme = inject(LlTheme);
    private readonly memory = new TransferMemory();
    private readonly batches: UploadBatch[] = [];
    private readonly batchViews = signal<IBatchView[]>([]);
    /** Uploads of the API that were cancelled here: a list that was asked before still has them */
    private readonly cancelled = new Set<string>();
    private readonly left = signal<IUploadRecord[]>([]);
    private readonly reads = signal(0);
    /** What was written of each download */
    private readonly written = new Map<string, number>();
    private readonly unread: UploadTransfer[] = [];
    private readonly entries: IEntry[] = [];
    /** Without starting, in order */
    private readonly fresh: Transfer[] = [];
    private readonly views = signal<ITransferItem[]>([]);
    private readonly queueState = signal<QueueState>('idle');

    private readonly relay = signal(false);
    private readonly ended = signal<IFinished[]>([]);
    /** Files whose download has just ended */
    private readonly recent = signal<ReadonlySet<string>>(new Set());
    /** Bytes of what has ended since there was nothing to do: without them the total would go backwards */
    private readonly behind = signal(0);

    /** Only in the app */
    private native?: Promise<NativeApp>;
    private phone?: NativeApp;
    private stunUrls?: Promise<string[]>;
    private readonly doors = new Doors();
    private reading = 0;
    private leaving = false;
    private telling?: ReturnType<typeof setTimeout>;
    private remembering?: ReturnType<typeof setTimeout>;
    private refreshing?: ReturnType<typeof setTimeout>;
    private heartbeat?: ReturnType<typeof setTimeout>;
    private wakeLock?: Promise<{ release(): Promise<void> } | undefined>;

    public readonly items = this.views.asReadonly();
    /** Many files that were chosen at once: each one is seen as only one thing */
    public readonly many = this.batchViews.asReadonly();
    public readonly state = this.queueState.asReadonly();
    public readonly running = computed(() => this.items().some(({ status }) => RUNNING.includes(status)));
    /** All of them together. Nothing when none is left */
    public readonly summary = computed(() => {
        const items = this.items().filter(({ status }) => status !== 'done');

        if (!items.length) {
            return undefined;
        }

        const sum = (value: (item: ITransferItem) => number) => items.reduce((total, item) => total + value(item), 0);
        const total = sum(({ size }) => size) + this.behind();
        const bytes = sum((item) => item.bytes) + this.behind();
        // Small files end before their speed is known: the one of all of them is
        const speed =
            sum((item) => (item.batch ? 0 : item.speed)) + this.many().reduce((total, { speed }) => total + speed, 0);

        return {
            count: items.length,
            total,
            bytes,
            speed,
            percent: total ? Math.min(99, Math.floor((bytes / total) * 100)) : 0,
            /** Seconds */
            left: speed ? (total - bytes) / speed : undefined,
        };
    });
    /** They do not go on until the user does something */
    public readonly needed = computed(
        () => this.items().filter(({ status }) => ['choosing', 'done', 'failed'].includes(status)).length,
    );
    /** How the download of each file goes, by its id */
    private readonly downloads = computed(
        () => new Map(this.items().flatMap((item) => (item.file ? [[item.file, item] as const] : []))),
    );
    /** The last ones first */
    public readonly history = this.ended.asReadonly();
    public readonly uploaded = new Subject<VitralFile>();
    /** Uploads that another visit left halfway, and this browser remembers */
    public readonly unfinished = this.left.asReadonly();
    /** It is not known yet what is remembered */
    public readonly recalling = signal(false);
    /** A download of the app is in its folder */
    public readonly saved = new Subject<{ id: string; name: string }>();
    /** Dropped in the window of the app, or shared by another application */
    public readonly given = signal<IPicked | undefined>(undefined);
    /** There is no direct way, and it goes slowly through someone else */
    public readonly relayed = this.relay.asReadonly();
    /** It changes when files say something about themselves */
    public readonly found = this.reads.asReadonly();

    private readonly queue = new PartQueue({
        open: () => this.open(),
        onState: (state) => this.queueState.set(state),
        pace: new Pace(this.source.connections),
    });

    /** Each one is seen where its file is, and there is no other screen for them */
    public readonly inPlace = !!this.source.inPlace;

    /** What the app does better than a browser. Nothing in a browser */
    public get app(): Promise<NativeApp> | undefined {
        return isApp() ? (this.native ??= this.loadApp()) : undefined;
    }

    /** For whoever comes with a link: nothing is remembered for another visit. Only in the browser */
    public initGuest() {
        this.listen();
        // This browser may also have an account, which remembers its own
        void this.memory
            .all()
            .then((all) => PrivateStore.clean(all.map(({ id }) => id)))
            .catch(() => {});
    }

    /** Listeners of the page. Only in the browser */
    public init() {
        this.listen();

        if (isPhoneApp()) {
            effect(
                () => {
                    const dark = this.theme.scheme() === 'dark';

                    void this.app?.then((app) => app.paint(dark));
                },
                { injector: this.injector },
            );
        }

        // The session may arrive after the page
        const waiting = effect(
            () => {
                const user = this.session.me()?.id;

                if (user) {
                    waiting.destroy();
                    // Private windows may not have where to save
                    this.recalling.set(true);
                    untracked(() => void this.recall(user).catch(() => {}).finally(() => this.recalling.set(false)));
                    void this.app?.then((app) => app.onDrop((picked) => this.given.set(picked))).catch(() => {});
                }
            },
            { injector: this.injector, manualCleanup: true },
        );
    }

    /**
     * They start at once, except the ones that wait for a decision. What is returned knows its id of the API later, when
     * its turn arrives
     */
    public upload(files: IUploadSource[], handles: Remembered[] = []) {
        const { create, complete, cancel } = this.api.uploads;
        const transfers = files.map((file) =>
            this.add(
                (onChange) =>
                    new UploadTransfer(file, { create, complete, cancel }, this.queue, onChange, (uploaded) =>
                        this.uploaded.next(uploaded),
                    ),
            ),
        );
        const user = this.session.me()?.id;

        if (user && transfers.length) {
            const id = crypto.randomUUID();

            this.batches.push(
                new UploadBatch({ id, kind: 'upload', user, handles, entries: [], at: 0 }, [...transfers]),
            );
            this.rememberSoon();
        }

        this.unread.push(...transfers);
        this.read();
        this.refresh();
        this.next();

        return transfers;
    }

    /** What is already going up is not sent twice */
    public withoutRunning(files: IPickedFile[]) {
        const running = new Set(
            this.entries.flatMap(({ transfer }) =>
                transfer instanceof UploadTransfer ? fileKey(factsOf(transfer)) : [],
            ),
        );

        return files.filter((file) => !running.has(fileKey(factsOf(file))));
    }

    /** Divides them by whether Vitral has them. When it can not be known, they are new */
    public async divide<T extends IPickedFile>(files: T[]): Promise<{ fresh: T[]; known: T[] }> {
        const known = new Set<T>();

        try {
            for (let index = 0; index < files.length; index += ASK) {
                const some = files.slice(index, index + ASK);
                const positions = await this.api.uploads.known(
                    some.map(({ file, path }) => ({
                        path,
                        name: file.name,
                        size: file.size,
                        modifiedAt: new Date(file.lastModified).toISOString(),
                    })),
                );

                positions.forEach((position) => known.add(some[position]));
            }
        } catch {
            // Uploading them again is better than not uploading them
        }

        return { fresh: files.filter((file) => !known.has(file)), known: [...known] };
    }

    /** What to do with the ones that say where they were made. They were waiting for it */
    public decide(transfers: UploadTransfer[], removeLocation: boolean) {
        transfers.forEach((transfer) => (transfer.removeLocation ??= removeLocation));
        this.touch(transfers);
        this.next();
    }

    public plan(transfers: UploadTransfer[], plan: IUploadPlan) {
        transfers.forEach((transfer) => (transfer.plan = plan));
        this.touch(transfers);
    }

    /**
     * Goes on with what another visit left: with the files that are given, or with what the browser remembers. Returns how
     * many are not there anymore
     */
    public async goOn({ id, handles, entries }: IUploadRecord, given?: IPickedFile[], tagIds?: Set<number>) {
        const wanted = new Map(entries.map((entry) => [fileKey(entry), entry]));
        const files = (given ?? (await this.openAgain(handles, entries))).flatMap((picked): IUploadSource[] => {
            const entry = wanted.get(fileKey(factsOf(picked)));

            if (!entry) {
                return [];
            }

            const plan = entry.plan && {
                ...entry.plan,
                // Some may have been deleted meanwhile
                tagIds: entry.plan.tagIds.filter((tag) => tagIds?.has(tag) ?? true),
            };

            return [
                { ...picked, plan, removeLocation: entry.removeLocation ?? !!this.session.me()?.removeLocation },
            ];
        });

        if (!files.length) {
            return entries.length;
        }

        // The last ones may have arrived without time to write it
        this.upload((await this.divide(files)).fresh, handles);
        await this.drop(id);

        return entries.length - files.length;
    }

    /** What another visit left will not go on */
    public async discard({ id, entries }: IUploadRecord, uploads: Upload[]) {
        const keys = new Set(entries.map(fileKey));

        await this.drop(id);
        await Promise.all(
            uploads.filter((upload) => keys.has(uploadKey(upload))).map((upload) => this.api.uploads.cancel(upload.id)),
        );
    }

    /** Whoever logs out leaves nothing in this browser */
    public async leave() {
        const user = this.session.me()?.id;

        this.leaving = true;
        this.fresh.length = 0;
        await Promise.all(
            this.entries.map(({ transfer }) =>
                transfer instanceof StoredTransfer ? transfer.cancel().catch(() => {}) : transfer.pause(),
            ),
        );

        const records = await this.memory.all().catch(() => []);

        await Promise.all(
            records.filter((record) => record.user === user).map(({ id }) => this.memory.delete(id).catch(() => {})),
        );
        await (await this.app)?.clean([]).catch(() => {});
    }

    /** Of a file, while there is something to say about it */
    public downloadOf(fileId: string): ITransferItem | 'ended' | undefined {
        return this.downloads().get(fileId) ?? (this.recent().has(fileId) ? 'ended' : undefined);
    }

    /**
     * The same file does not come down twice at once: if it had stopped, it goes on. Returns whether something has
     * started
     */
    public download(file: VitralFile) {
        return this.bring(
            file.id,
            (onChange) =>
                new DownloadTransfer(
                    file,
                    (id) => this.source.download(id),
                    (target) => this.openStore(target),
                    this.queue,
                    onChange,
                ),
        );
    }

    /** All of them in a ZIP. `look` says which ones there are, now and if one of them disappears meanwhile */
    public downloadZip(name: string, files: IZipSource[], look: () => Promise<IZipSource[]>) {
        return this.bring(
            ZIP,
            (onChange) =>
                new ZipTransfer(
                    ZIP,
                    name,
                    files,
                    look,
                    (ids) => this.source.downloads!(ids),
                    (target) => this.openStore(target),
                    this.queue,
                    onChange,
                ),
        );
    }

    /** Ids of the API of the uploads that are here */
    public uploadIds() {
        return [
            ...this.cancelled,
            ...this.entries.flatMap(({ transfer }) =>
                transfer instanceof UploadTransfer ? (transfer.uploadId ?? []) : [],
            ),
        ];
    }

    public pause(id: string) {
        const transfer = this.find(id);

        this.unqueue(transfer);
        transfer.pause();
    }

    public resume(id: string) {
        this.goOnWith([this.find(id)]);
    }

    /** All of them, or only the ones that were chosen at once */
    public pauseAll(batch?: string) {
        this.some(batch)
            .filter(({ current }) => current === 'waiting' || current === 'working')
            .forEach((transfer) => {
                this.unqueue(transfer);
                transfer.pause();
            });
    }

    public resumeAll(batch?: string) {
        this.goOnWith(this.some(batch).filter(({ current }) => current === 'paused' || current === 'failed'));
    }

    /** Only what failed, while the rest goes on */
    public retryAll(batch: string) {
        this.goOnWith(this.some(batch).filter(({ current }) => current === 'failed'));
    }

    /** What has already arrived stays */
    public async cancelAll(batch: string) {
        const transfers = this.some(batch);
        const gone = new Set(transfers);

        this.fresh.splice(0, this.fresh.length, ...this.fresh.filter((one) => !gone.has(one)));
        this.unread.splice(0, this.unread.length, ...this.unread.filter((one) => !gone.has(one)));
        this.entries.splice(0, this.entries.length, ...this.entries.filter(({ transfer }) => !gone.has(transfer)));
        transfers.forEach((transfer) => this.gone(transfer));
        this.refresh();
        this.next();
        await inLanes(transfers, (transfer) => this.drain(transfer));
    }

    public clearHistory() {
        this.ended.set([]);
    }

    /** Also what had already arrived */
    public async cancel(id: string) {
        const transfer = this.find(id);

        this.forget(id);
        await this.drain(transfer);
    }

    /** It is finished: only from the list */
    public forget(id: string) {
        const transfer = this.find(id);

        this.unqueue(transfer);
        this.entries.splice(
            this.entries.findIndex((entry) => entry.transfer === transfer),
            1,
        );
        this.gone(transfer);

        if (transfer instanceof StoredTransfer && transfer.copy && transfer.view.status === 'done') {
            this.end(transfer);
            void transfer.release();
        }

        this.refresh();
        this.next();
    }

    /** Whether the user can choose the file where a download is written */
    public get toDisk() {
        return DiskStore.supported;
    }

    /** Without a copy in the browser. It has to be called when the user presses something */
    public async saveDirectly(id: string) {
        const transfer = this.find(id) as StoredTransfer;
        const { name, size, pieces } = transfer;
        let store: IDownloadStore | undefined;

        try {
            store = await (this.toDisk ? DiskStore.open(name) : StreamStore.open(name, size, pieces));
        } catch (error) {
            transfer.fail(Object.assign(new Error('It can not be saved', { cause: error }), { name: 'NotSavedError' }));
        }

        if (store) {
            await transfer.saveIn(store);
        }
    }

    private listen() {
        addEventListener('online', () => this.queue.wake());
        addEventListener('beforeunload', (event) => {
            if (this.running()) {
                event.preventDefault();
            }
        });
        // Browsers release it when the page is hidden
        document.addEventListener('visibilitychange', () => {
            if (document.visibilityState === 'visible') {
                this.wakeLock = undefined;
                this.stayAwake();
            }
        });
    }

    private some(batch?: string): Transfer[] {
        return batch
            ? [...this.batches.find(({ record }) => record.id === batch)!.transfers]
            : this.entries.map(({ transfer }) => transfer);
    }

    private async drain(transfer: Transfer) {
        if (transfer instanceof UploadTransfer && transfer.uploadId) {
            this.cancelled.add(transfer.uploadId);
        }

        try {
            await transfer.cancel();
        } catch {
            // The API deletes the uploads nobody continues
        }
    }

    private bring(key: string, create: (onChange: (status: boolean) => void) => StoredTransfer) {
        const known = this.entries.find(
            ({ transfer }) => transfer instanceof StoredTransfer && transfer.key === key,
        )?.transfer;

        if (known) {
            const stopped = known.current === 'paused' || known.current === 'failed';

            if (stopped) {
                this.goOnWith([known]);
            }

            return stopped;
        }

        // Pressed again by mistake: there it is
        if (this.recent().has(key)) {
            return false;
        }

        this.add(create);
        this.refresh();
        this.next();

        return true;
    }

    private add<T extends Transfer>(create: (onChange: (status: boolean) => void) => T) {
        const transfer = create((status) => this.changed(status));

        this.entries.push({ transfer, speed: 0, measured: { at: Date.now(), bytes: 0 } });
        this.fresh.push(transfer);

        return transfer;
    }

    /** The ones that are first in the list, as they are the first ones that will start */
    private read() {
        while (this.reading < READERS && this.unread.length) {
            this.reading++;
            void this.unread
                .shift()!
                .read()
                // It will fail again when it starts, and there it is told
                .catch(() => {})
                .finally(() => {
                    this.reading--;
                    this.tellReads();
                    this.read();
                    this.next();
                });
        }
    }

    private tellReads() {
        const tell = () => {
            clearTimeout(this.telling);
            this.telling = undefined;
            this.reads.update((times) => times + 1);
        };

        if (this.reading || this.unread.length) {
            this.telling ??= setTimeout(tell, REFRESH);
        } else {
            tell();
        }
    }

    private goOnWith(transfers: Transfer[]) {
        transfers.forEach((transfer) => transfer.wait());
        this.fresh.push(...transfers);
        this.next();
    }

    private end(transfer: Transfer) {
        const { id, kind, name, size } = transfer;
        const target = isApp() && transfer instanceof StoredTransfer ? transfer.target : undefined;

        if (transfer instanceof StoredTransfer) {
            this.notice(transfer.key);
        }

        this.behind.update((bytes) => bytes + size);

        // Thousands of them say less than one that counts them, when all of them are over
        if (!this.batchOf(transfer)?.whole) {
            this.note({ id, kind, name, size, at: Date.now(), target });
        }
    }

    private note(one: IFinished) {
        this.ended.update((ended) => [one, ...ended].slice(0, HISTORY));
    }

    private batchOf(transfer: Transfer) {
        return transfer instanceof UploadTransfer
            ? this.batches.find(({ transfers }) => transfers.includes(transfer))
            : undefined;
    }

    private notice(fileId: string) {
        const change = (work: (ids: Set<string>) => void) =>
            this.recent.update((ids) => {
                const next = new Set(ids);
                work(next);

                return next;
            });

        change((ids) => ids.add(fileId));
        setTimeout(() => change((ids) => ids.delete(fileId)), JUST_NOW);
    }

    private touch(transfers: UploadTransfer[]) {
        const some = new Set(transfers);

        this.batches
            .filter((batch) => batch.transfers.some((transfer) => some.has(transfer)))
            .forEach((batch) => (batch.changed = true));
        this.rememberSoon();
    }

    /** It finished, or it will not go on */
    private gone(transfer: Transfer, arrived = false) {
        const batch = this.batchOf(transfer);

        if (batch) {
            batch.remove(transfer as UploadTransfer, arrived);

            if (!batch.transfers.length && batch.whole && batch.arrived.count) {
                this.note({ id: batch.record.id, kind: 'upload', name: batch.name, at: Date.now(), ...batch.arrived });
            }

            // If the page is closed now, nothing has to look as if it was halfway
            if (!batch.transfers.length && !this.leaving) {
                void this.remember().catch(() => {});
                return;
            }
        }

        this.rememberSoon();
    }

    private rememberSoon() {
        if (this.leaving) {
            return;
        }

        this.remembering ??= setTimeout(() => {
            this.remembering = undefined;
            // Private windows may not have where. Transfers do not need it
            void this.remember().catch(() => {});
        }, REMEMBER);
    }

    private async remember() {
        if (this.leaving) {
            return;
        }

        const user = this.session.me()?.id;
        const at = Date.now();

        for (const batch of this.batches.filter(({ changed }) => changed)) {
            batch.changed = false;

            if (batch.transfers.length) {
                const entries = batch.transfers.map((transfer) => ({
                    ...factsOf(transfer),
                    plan: transfer.plan,
                    removeLocation: transfer.removeLocation,
                }));

                await this.memory.save({ ...batch.record, entries, at });
            } else {
                this.batches.splice(this.batches.indexOf(batch), 1);
                await this.memory.delete(batch.record.id);
            }
        }

        const downloads = this.entries.flatMap(({ transfer }) =>
            transfer instanceof DownloadTransfer && transfer.progress
                ? { file: transfer.file, ...transfer.progress }
                : [],
        );

        for (const { file, id, partSize, done } of downloads) {
            if (user && this.written.get(id) !== done.length) {
                this.written.set(id, done.length);
                await this.memory.save({ kind: 'download', id, user, file, partSize, done, at });
            }
        }

        for (const id of [...this.written.keys()].filter((known) => !downloads.some((one) => one.id === known))) {
            this.written.delete(id);
            await this.memory.delete(id);
        }
    }

    private async recall(user: string) {
        const app = await this.app;
        const records = await this.memory.take(user);
        const downloads = records.filter((record): record is IDownloadRecord => record.kind === 'download');

        this.left.set(records.filter((record): record is IUploadRecord => record.kind === 'upload'));
        downloads.forEach(({ id, file, partSize, done }) => {
            this.written.set(id, done.length);
            this.entries.push({
                transfer: new DownloadTransfer(
                    file,
                    (fileId) => this.source.download(fileId),
                    (target) => this.openStore(target),
                    this.queue,
                    (status) => this.changed(status),
                    {
                        id,
                        partSize,
                        done,
                        open: () =>
                            app?.openStore(id, file.size) ??
                            PrivateStore.open(file.name, file.size, createPrivateWorker(), id),
                        remove: () => app?.removeStore(id) ?? PrivateStore.remove(id),
                    },
                ),
                speed: 0,
                measured: { at: Date.now(), bytes: 0 },
            });
        });
        this.refresh();

        const all = await this.memory.all();
        const keep = all.map(({ id }) => id);

        if (app) {
            const roots = all.flatMap((record) => (record.kind === 'upload' ? record.handles.filter(isRoot) : []));

            await app.clean([...keep, ...roots.map(({ root }) => root)]);
        } else {
            await PrivateStore.clean(keep);
        }
    }

    private async drop(id: string) {
        this.left.update((records) => records.filter((record) => record.id !== id));
        await this.memory.delete(id).catch(() => {});
    }

    private next() {
        const waiting = new Set(this.fresh);
        const running = this.entries.filter(
            ({ transfer }) => !waiting.has(transfer) && RUNNING.includes(transfer.current),
        ).length;

        this.fresh
            // Until it is known what to do with them, the ones behind go before
            .filter((transfer) => !(transfer instanceof UploadTransfer) || (transfer.looked && !transfer.undecided))
            .slice(0, Math.max(0, MAX_AT_ONCE - running))
            .forEach((transfer) => {
                this.unqueue(transfer);
                void transfer.start();
            });
        this.stayAwake();
    }

    private changed(status: boolean) {
        if (status) {
            // It is already in the list of files, or in the downloads of the browser
            this.entries
                .filter(({ transfer: { current, copy } }) => current === 'done' && !copy)
                .forEach((entry) => {
                    this.phone?.arrived(entry.transfer.view);
                    this.end(entry.transfer);
                    this.entries.splice(this.entries.indexOf(entry), 1);
                    this.gone(entry.transfer, true);
                });

            if (this.entries.length <= MANY) {
                this.refresh();
            }

            // Not from inside of the one that is changing
            queueMicrotask(() => this.next());
        }

        this.refreshing ??= setTimeout(() => this.refresh(), REFRESH);
        this.rememberSoon();
    }

    private refresh() {
        const now = Date.now();

        clearTimeout(this.refreshing);
        clearTimeout(this.heartbeat);
        this.refreshing = undefined;

        const whole = this.batches.filter((batch) => batch.whole && batch.transfers.length);
        const batches = new Map<Transfer, UploadBatch>(
            whole.flatMap((batch) => batch.transfers.map((transfer) => [transfer, batch] as const)),
        );
        const fresh = new Set(this.fresh);
        const inside = new Map(whole.map((batch) => [batch, [] as ITransferItem[]]));

        this.views.set(
            this.entries.map((entry) => {
                const { transfer } = entry;
                const { view } = transfer;
                const batch = batches.get(transfer);
                const item: ITransferItem = {
                    ...view,
                    speed: measure(entry, view.bytes, view.status === 'working', now),
                    file: transfer instanceof StoredTransfer ? transfer.key : undefined,
                    path: transfer instanceof UploadTransfer ? transfer.path : undefined,
                    started: RUNNING.includes(view.status) && !fresh.has(transfer),
                    batch: batch?.record.id,
                };

                if (batch) {
                    inside.get(batch)!.push(item);
                }

                return item;
            }),
        );
        this.batchViews.set(
            whole.map((batch) => {
                const items = inside.get(batch)!;

                measure(
                    batch.meter,
                    batch.bytesOf(items),
                    items.some(({ status }) => RUNNING.includes(status)),
                    now,
                );

                return batch.look(items);
            }),
        );

        if (!this.items().length) {
            this.behind.set(0);
        }

        this.phone?.follow(this.items());

        // When nothing arrives nobody warns, and the last speed would stay there
        if (this.items().some(({ status }) => status === 'working')) {
            this.heartbeat = setTimeout(() => this.refresh(), 1000);
        }
    }

    private find(id: string) {
        return this.entries.find(({ transfer }) => transfer.id === id)!.transfer;
    }

    private unqueue(transfer: Transfer) {
        const index = this.fresh.indexOf(transfer);

        if (index >= 0) {
            this.fresh.splice(index, 1);
        }
    }

    private async loadApp() {
        const { NativeApp: App } = await import('../../../transfer/app/native-app.class');
        const app = new App(
            (device) => this.api.connections.node(device),
            (key, values) => this.transloco.translate(`transfers.notice.${key}`, values),
        );

        app.onDirect = (direct) => this.relay.set(!direct);
        app.onSaved = (id, name) => this.saved.next({ id, name });
        this.phone = isPhoneApp() ? app : undefined;

        return app;
    }

    private async openAgain(handles: Remembered[], entries: IUploadRecord['entries']) {
        const app = await this.app;

        return app
            ? app.openAgain(handles as INativeRoot[])
            : openAgain(handles as FileSystemHandle[], entries);
    }

    private async open(): Promise<IConnection> {
        const app = await this.app;

        if (app) {
            return app.open();
        }

        try {
            return await RtcConnection.open(
                await this.settings(),
                (sdp) => this.source.connect(sdp),
                this.doors,
            );
        } catch (error) {
            this.stunUrls = undefined;
            throw error;
        }
    }

    private settings() {
        return (this.stunUrls ??= this.source.stunUrls().catch((error) => {
            this.stunUrls = undefined;
            throw error;
        }));
    }

    private async openStore({ name, size, type }: ISavedAs): Promise<IDownloadStore | undefined> {
        const app = await this.app;

        if (app) {
            return app.createStore(name, size);
        }

        if (size <= SMALL) {
            return new MemoryStore(name, type);
        }

        try {
            return await PrivateStore.open(name, size, createPrivateWorker());
        } catch {
            // It does not fit, or this browser does not have it
            return undefined;
        }
    }

    /** A phone that turns its screen off stops the page, except the one of the app */
    private stayAwake() {
        if (this.running() && !isPhoneApp()) {
            this.wakeLock ??= (async () => navigator.wakeLock?.request('screen'))().catch(() => undefined);
        } else {
            void this.wakeLock?.then((lock) => lock?.release());
            this.wakeLock = undefined;
        }
    }
}
