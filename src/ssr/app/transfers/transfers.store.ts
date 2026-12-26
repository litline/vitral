import { computed, inject, Injectable, signal } from '@angular/core';
import { Subject } from 'rxjs';

import { VitralFile } from '@package';

import { DownloadTransfer } from '../../../transfer/browser/download-transfer.class';
import { PartQueue, QueueState } from '../../../transfer/browser/part-queue.class';
import { RtcConnection } from '../../../transfer/browser/rtc-connection.class';
import { DiskStore } from '../../../transfer/browser/stores/disk-store.class';
import { IDownloadStore } from '../../../transfer/browser/stores/download-store.interface';
import { MemoryStore } from '../../../transfer/browser/stores/memory-store.class';
import { PrivateStore } from '../../../transfer/browser/stores/private-store.class';
import { StreamStore } from '../../../transfer/browser/stores/stream-store.class';
import { ITransferView, Transfer } from '../../../transfer/browser/transfer.class';
import { UploadTransfer } from '../../../transfer/browser/upload-transfer.class';
import { PART_SIZE, partCount } from '../../../transfer/protocol/parts.function';

import { CommonTokens } from '@common/common.tokens';

import { createPrivateWorker } from './create-private-worker.function';

export interface ITransferItem extends ITransferView {
    /** Bytes per second */
    speed: number;
}

/** Up to here a download fits in the memory of any phone */
const SMALL = 64 * 1024 * 1024;
/** The rest wait: with hundreds of files, each one asks the API for something */
const MAX_AT_ONCE = 3;
const REFRESH = 250;

const RUNNING: ITransferView['status'][] = ['waiting', 'working', 'finishing'];

interface IEntry {
    transfer: Transfer;
    speed: number;
    measured: { at: number; bytes: number };
}

/** Uploads and downloads of this page. They go on while the user moves through the screens */
@Injectable({ providedIn: 'root' })
export class TransfersStore {
    private readonly api = inject(CommonTokens.API);
    private readonly entries: IEntry[] = [];
    /** Without starting, in order */
    private readonly fresh: Transfer[] = [];
    private readonly views = signal<ITransferItem[]>([]);
    private readonly queueState = signal<QueueState>('idle');

    private stunUrls?: Promise<string[]>;
    private refreshing?: ReturnType<typeof setTimeout>;
    private heartbeat?: ReturnType<typeof setTimeout>;
    private wakeLock?: Promise<{ release(): Promise<void> } | undefined>;

    public readonly items = this.views.asReadonly();
    public readonly state = this.queueState.asReadonly();
    public readonly running = computed(() => this.items().some(({ status }) => RUNNING.includes(status)));
    public readonly uploaded = new Subject<VitralFile>();

    private readonly queue = new PartQueue({
        open: () => this.open(),
        onState: (state) => this.queueState.set(state),
    });

    /** Listeners of the page. Only in the browser */
    public init() {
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
        // Private windows may not have where to save
        PrivateStore.clean().catch(() => {});
    }

    /** They start at once. What is returned knows its id of the API later, when its turn arrives */
    public upload(files: File[]) {
        return files.map((file) => {
            const { create, complete, cancel } = this.api.uploads;

            return this.add(
                (onChange) =>
                    new UploadTransfer(file, { create, complete, cancel }, this.queue, onChange, (uploaded) =>
                        this.uploaded.next(uploaded),
                    ),
            );
        });
    }

    public download(file: VitralFile) {
        this.add(
            (onChange) =>
                new DownloadTransfer(
                    file,
                    (id) => this.api.files.download(id),
                    (target) => this.openStore(target),
                    this.queue,
                    onChange,
                ),
        );
    }

    /** Ids of the API of the uploads that are here */
    public uploadIds() {
        return this.entries.flatMap(({ transfer }) =>
            transfer instanceof UploadTransfer ? (transfer.uploadId ?? []) : [],
        );
    }

    public pause(id: string) {
        const transfer = this.find(id);

        this.unqueue(transfer);
        transfer.pause();
    }

    public resume(id: string) {
        this.fresh.push(this.find(id));
        this.next();
    }

    /** Also what had already arrived */
    public async cancel(id: string) {
        const transfer = this.find(id);

        this.forget(id);

        try {
            await transfer.cancel();
        } catch {
            // The API deletes the uploads nobody continues
        }
    }

    /** It is finished: only from the list */
    public forget(id: string) {
        const transfer = this.find(id);

        this.unqueue(transfer);
        this.entries.splice(
            this.entries.findIndex((entry) => entry.transfer === transfer),
            1,
        );

        if (transfer instanceof DownloadTransfer && transfer.copy && transfer.view.status === 'done') {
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
        const transfer = this.find(id) as DownloadTransfer;
        const { name, size } = transfer;
        let store: IDownloadStore | undefined;

        try {
            store = await (this.toDisk
                ? DiskStore.open(name)
                : StreamStore.open(name, size, partCount(size, PART_SIZE)));
        } catch (error) {
            transfer.fail(Object.assign(new Error('It can not be saved', { cause: error }), { name: 'NotSavedError' }));
        }

        if (store) {
            await transfer.saveIn(store);
        }
    }

    private add<T extends Transfer>(create: (onChange: (status: boolean) => void) => T) {
        const transfer = create((status) => this.changed(status));

        this.entries.push({ transfer, speed: 0, measured: { at: Date.now(), bytes: 0 } });
        this.fresh.push(transfer);
        this.refresh();
        this.next();

        return transfer;
    }

    private next() {
        const waiting = new Set(this.fresh);
        const running = this.entries.filter(
            ({ transfer }) => !waiting.has(transfer) && RUNNING.includes(transfer.view.status),
        ).length;

        this.fresh.splice(0, Math.max(0, MAX_AT_ONCE - running)).forEach((transfer) => void transfer.start());
        this.stayAwake();
    }

    private changed(status: boolean) {
        if (status) {
            // It is already in the list of files, or in the downloads of the browser
            this.entries
                .filter(({ transfer: { view } }) => view.status === 'done' && !view.copy)
                .forEach((entry) => this.entries.splice(this.entries.indexOf(entry), 1));
            this.refresh();
            // Not from inside of the one that is changing
            queueMicrotask(() => this.next());
        } else {
            this.refreshing ??= setTimeout(() => this.refresh(), REFRESH);
        }
    }

    private refresh() {
        const now = Date.now();

        clearTimeout(this.refreshing);
        clearTimeout(this.heartbeat);
        this.refreshing = undefined;
        this.views.set(
            this.entries.map((entry) => {
                const { view } = entry.transfer;
                const seconds = (now - entry.measured.at) / 1000;

                if (view.status !== 'working') {
                    entry.speed = 0;
                    entry.measured = { at: now, bytes: view.bytes };
                } else if (seconds >= 1) {
                    // A part that is tried again takes bytes away
                    const speed = Math.max(0, view.bytes - entry.measured.bytes) / seconds;

                    entry.speed = entry.speed ? entry.speed * 0.7 + speed * 0.3 : speed;
                    entry.speed = entry.speed < 1000 ? 0 : entry.speed;
                    entry.measured = { at: now, bytes: view.bytes };
                }

                return { ...view, speed: entry.speed };
            }),
        );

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

    private async open() {
        this.stunUrls ??= this.api.connections.settings().then(({ stunUrls }) => stunUrls);

        try {
            return await RtcConnection.open(
                await this.stunUrls,
                async (sdp) => (await this.api.connections.connect(sdp)).sdp,
            );
        } catch (error) {
            this.stunUrls = undefined;
            throw error;
        }
    }

    private async openStore({ name, size, type }: VitralFile): Promise<IDownloadStore | undefined> {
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

    /** A phone that turns its screen off stops the page */
    private stayAwake() {
        if (this.running()) {
            this.wakeLock ??= (async () => navigator.wakeLock?.request('screen'))().catch(() => undefined);
        } else {
            void this.wakeLock?.then((lock) => lock?.release());
            this.wakeLock = undefined;
        }
    }
}
