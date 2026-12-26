import { ITransferView } from '../browser/transfer.class';

import { INotice } from './native.types';

export type NoticeWords = (
    key: 'broken' | 'download' | 'ended' | 'files' | 'mixed' | 'upload',
    values?: Record<string, unknown>,
) => string;

const RUNNING: ITransferView['status'][] = ['waiting', 'working', 'finishing'];

/** What a phone tells about the transfers while the user does something else */
export class TransferNotice {
    /** Since something started, until nothing is left. What arrives disappears from the page, but it still counts here */
    private readonly seen = new Map<string, ITransferView>();

    /** It has arrived */
    public arrived(view: ITransferView) {
        this.seen.set(view.id, { ...view, status: 'done', bytes: view.size });
    }

    /** `null`, when there is nothing to tell anymore. `undefined`, when there was nothing already */
    public read(items: ITransferView[], words: NoticeWords): INotice | null | undefined {
        const here = new Set(items.map(({ id }) => id));

        items
            .filter(({ id, status }) => this.seen.has(id) || RUNNING.includes(status))
            .forEach((view) => this.seen.set(view.id, view));
        // Cancelled
        [...this.seen.values()]
            .filter(({ id, status }) => status !== 'done' && !here.has(id))
            .forEach(({ id }) => this.seen.delete(id));

        const all = [...this.seen.values()];

        if (all.some(({ status }) => RUNNING.includes(status))) {
            return this.going(all, words);
        }

        this.seen.clear();

        if (!all.length) {
            return undefined;
        }

        if (all.some(({ status }) => status === 'failed')) {
            return { title: words('broken'), text: this.names(all, words) };
        }

        // Whoever pauses it already knows
        return all.every(({ status }) => status === 'done')
            ? { title: words('ended'), text: this.names(all, words) }
            : null;
    }

    private going(all: ITransferView[], words: NoticeWords): INotice {
        const sum = (key: 'bytes' | 'size') => all.reduce((total, view) => total + view[key], 0);
        const kinds = new Set(all.map(({ kind }) => kind));

        return {
            title: words(kinds.size > 1 ? 'mixed' : all[0].kind),
            text: this.names(all, words),
            percent: Math.min(100, Math.floor((sum('bytes') / Math.max(1, sum('size'))) * 100)),
        };
    }

    private names(all: ITransferView[], words: NoticeWords) {
        const done = all.filter(({ status }) => status === 'done').length;

        return all.length === 1 ? all[0].name : words('files', { done, total: all.length });
    }
}
