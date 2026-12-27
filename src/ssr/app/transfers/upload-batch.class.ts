import { IUploadRecord } from '../../../transfer/browser/memory/memory-record.type';
import { UploadTransfer } from '../../../transfer/browser/upload-transfer.class';

import type { ITransferItem } from './transfers.store';

/** A folder of the device, with how many of its files have arrived */
export interface IBatchPlace {
    /** `Musica/Capaz/20 Golpes`. Empty for loose files */
    path: string;
    total: number;
    done: number;
    /** Its files that are going up now */
    moving: ITransferItem[];
}

/** Many files that were chosen at once, seen as only one thing */
export interface IBatchView {
    id: string;
    /** The folder that was chosen. Nothing when they were loose files, or several folders */
    name: string;
    count: number;
    done: number;
    size: number;
    bytes: number;
    /** Bytes per second */
    speed: number;
    percent: number;
    /** What each dot is: a folder or, without folders, a file */
    dots: { of: 'files' | 'folders'; total: number; done: number[]; active: number[] };
    /** Folders with something going up, and the ones that go after */
    now: IBatchPlace[];
    next: IBatchPlace[];
    /** Folders that go after those */
    later: number;
    failed: ITransferItem[];
    live: boolean;
    paused: boolean;
}

/** With fewer, each file is seen on its own */
const MANY = 6;
const NEXT = 5;

/** Uploads that were chosen at once. The ones that arrive leave the list, but they still count */
export class UploadBatch {
    /** Something has to be written for another visit */
    public changed = true;
    public readonly name: string;
    public readonly whole: boolean;
    public readonly meter = { speed: 0, measured: { at: Date.now(), bytes: 0 } };

    private readonly places = new Map<string, { total: number; done: number }>();
    private count: number;
    private size: number;
    private done = 0;
    private doneSize = 0;

    constructor(
        public readonly record: IUploadRecord,
        public readonly transfers: UploadTransfer[],
    ) {
        const roots = new Set(transfers.map(({ path }) => path.split('/')[0]));

        this.name = roots.size === 1 ? [...roots][0] : '';
        this.whole = transfers.length > MANY;
        this.count = transfers.length;
        this.size = transfers.reduce((sum, { size }) => sum + size, 0);

        for (const { path } of transfers) {
            const place = this.places.get(path);

            if (place) {
                place.total++;
            } else {
                this.places.set(path, { total: 1, done: 0 });
            }
        }
    }

    /** What has arrived, once nothing is left */
    public get arrived() {
        return { count: this.done, size: this.doneSize };
    }

    /** It arrived, or it will not go on: then it is as if it had not been chosen */
    public remove(transfer: UploadTransfer, arrived: boolean) {
        const place = this.places.get(transfer.path)!;

        this.transfers.splice(this.transfers.indexOf(transfer), 1);
        this.changed = true;

        if (arrived) {
            this.done++;
            this.doneSize += transfer.size;
            place.done++;
        } else {
            this.count--;
            this.size -= transfer.size;
            place.total--;
        }
    }

    public bytesOf(items: ITransferItem[]) {
        return items.reduce((sum, { bytes }) => sum + bytes, this.doneSize);
    }

    /** With its items, in order */
    public look(items: ITransferItem[]): IBatchView {
        const moving = new Map<string, ITransferItem[]>();
        const waiting = new Set<string>();

        for (const item of items) {
            if (item.started) {
                moving.set(item.path!, [...(moving.get(item.path!) ?? []), item]);
            } else if (item.status !== 'failed') {
                waiting.add(item.path!);
            }
        }

        const toPlace = (path: string): IBatchPlace => ({
            path,
            ...this.places.get(path)!,
            moving: moving.get(path) ?? [],
        });
        const next = [...waiting].filter((path) => !moving.has(path));
        const bytes = this.bytesOf(items);

        return {
            id: this.record.id,
            name: this.name,
            count: this.count,
            done: this.done,
            size: this.size,
            bytes,
            speed: this.meter.speed,
            percent: this.size ? Math.min(99, Math.floor((bytes / this.size) * 100)) : 0,
            dots: this.dots(moving),
            now: [...moving.keys()].map(toPlace),
            next: next.slice(0, NEXT).map(toPlace),
            later: Math.max(0, next.length - NEXT),
            failed: items.filter(({ status }) => status === 'failed'),
            live: items.some(({ status }) => status !== 'paused' && status !== 'failed'),
            paused: items.some(({ status }) => status === 'paused'),
        };
    }

    private dots(moving: Map<string, ITransferItem[]>): IBatchView['dots'] {
        const range = (from: number, length: number) => Array.from({ length }, (_, index) => from + index);

        if (this.places.size === 1) {
            const active = [...moving.values()].flat().length;

            return { of: 'files', total: this.count, done: range(0, this.done), active: range(this.done, active) };
        }

        const places = [...this.places];

        return {
            of: 'folders',
            total: places.length,
            done: places.flatMap(([, { total, done }], index) => (done === total ? index : [])),
            active: places.flatMap(([path], index) => (moving.has(path) ? index : [])),
        };
    }
}
