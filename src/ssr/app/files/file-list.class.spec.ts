import { getFile } from '@mocks/library.mock';

import { FilesQuery, VitralFile } from '@package';

import { FileList } from './file-list.class';
import { FileSelection } from './file-selection.class';

const named = (from: number, count: number, prefix = 'f') =>
    Array.from({ length: count }, (_, index) => getFile(`${prefix}${from + index}`));

describe('FileList', () => {
    let files: VitralFile[];
    const changed = vi.fn();
    /** As the API does it */
    const ask = vi.fn(async ({ after, around, limit = 100, offset = 0 }: FilesQuery) => {
        const place = files.findIndex(({ id }) => id === around);
        const start = place < 0 ? offset : place - (place % limit);
        const from = after ? files.findIndex(({ id }) => id === after) + 1 : start;
        const data = files.slice(from, from + limit);

        return {
            data,
            ...(from + limit < files.length && { next: data.at(-1)!.id }),
            ...(!after && { total: files.length, offset: from }),
        };
    });
    const enter = async (opened?: string) => {
        const list = new FileList(ask, changed);
        list.enter({ in: 'unclassified' }, await ask({ around: opened }), opened);
        ask.mockClear();

        return list;
    };
    const see = async (list: FileList, from: number, to: number, first = from) => {
        list.see({ from, to }, first);
        await vi.advanceTimersByTimeAsync(200);
    };
    const drawn = (list: FileList) => {
        const { from, to } = list.seen();

        return Array.from({ length: to - from }, (_, index) => list.at(from + index)?.id);
    };

    beforeEach(() => {
        vi.useFakeTimers();
        changed.mockClear();
        files = named(0, 2350);
    });
    afterEach(() => vi.useRealTimers());

    it('should know how many there are, and only ask for what is seen', async () => {
        const list = await enter();
        expect(list.total()).toBe(2350);
        expect(list.files()).toHaveLength(100);

        // The bar is dragged to the end: what it passes over is not asked for
        list.see({ from: 700, to: 740 }, 700);
        list.see({ from: 1500, to: 1540 }, 1500);
        await see(list, 2310, 2350);
        expect(ask.mock.calls.map(([{ offset }]) => offset)).toStrictEqual([2200, 2300]);
        expect(drawn(list)).toStrictEqual(named(2310, 40).map(({ id }) => id));

        await see(list, 2320, 2350);
        expect(ask).toHaveBeenCalledTimes(2);
    });

    it('should ask again for what could not arrive', async () => {
        const list = await enter();
        ask.mockRejectedValueOnce(new Error('down'));
        await see(list, 250, 260, 250);
        await vi.advanceTimersByTimeAsync(6000);

        expect(drawn(list)[0]).toBe('f250');
    });

    it('should go on seeing the same files when there are new ones above', async () => {
        const list = await enter();
        await see(list, 1180, 1230, 1195);
        files = [...named(0, 130, 'new'), ...files];
        ask.mockClear();
        await list.reload();

        expect(list.total()).toBe(2480);
        expect(list.seen()).toStrictEqual({ from: 1310, to: 1360 });
        expect(drawn(list)[0]).toBe('f1180');
        expect(drawn(list)).not.toContain(undefined);
        // However many there are, only a few pages
        await vi.advanceTimersByTimeAsync(200);
        expect(ask.mock.calls.length).toBeLessThan(6);
    });

    it('should show what is new at the top', async () => {
        const list = await enter();
        files = [getFile('new'), ...files];
        await list.reload();

        expect(drawn(list)[0]).toBe('new');
    });

    it('should show the last ones when many have gone', async () => {
        const list = await enter();
        await see(list, 2300, 2350, 2320);
        files = named(0, 60);
        await list.reload();

        expect(list.seen()).toStrictEqual({ from: 10, to: 60 });
        expect(drawn(list)).not.toContain(undefined);
    });

    it('should always know the one that is open, until it is not there', async () => {
        const list = await enter('f1500');
        expect(list.indexOf('f1500')).toBe(1500);
        expect(drawn(list)).toContain('f1500');

        await see(list, 0, 40);
        files = [...named(0, 130, 'new'), ...files];
        await list.reload();
        expect(list.indexOf('f1500')).toBe(1630);

        files = files.filter(({ id }) => id !== 'f1500');
        await list.reload();
        expect(list.find('f1500')).toBeUndefined();
    });

    it('should not take what was asked for before a change, and say when there was one', async () => {
        const list = await enter();
        let answer!: () => void;
        ask.mockImplementationOnce(async () => {
            await new Promise<void>((resolve) => (answer = resolve));

            return { data: named(0, 100, 'old'), total: 2350, offset: 300 };
        });
        await see(list, 340, 360);
        await list.reload();
        answer();
        await vi.advanceTimersByTimeAsync(200);
        expect(list.at(340)?.id).toBe('f340');
        expect(changed).not.toHaveBeenCalled();

        files = files.slice(1);
        await see(list, 940, 960);
        expect(changed).toHaveBeenCalled();
    });

    describe('selection', () => {
        it('should choose everything, a whole piece, or one', async () => {
            const list = await enter();
            const selection = new FileSelection(list);
            selection.toggle(list.at(5)!);
            await see(list, 420, 440);
            await selection.reach(list.at(430)!);
            expect(selection.count()).toBe(426);
            expect(selection.has('f250')).toBe(true);

            await selection.toggleAll();
            expect(selection.count()).toBe(2350);
            expect(selection.all()).toBe(true);
            selection.toggle(list.at(0)!);
            expect(selection.count()).toBe(2349);
            expect(selection.all()).toBe(false);

            selection.drop(files.slice(0, 2340));
            expect(selection.files().map(({ id }) => id)).toStrictEqual(files.slice(2340).map(({ id }) => id));
        });

        it('should forget it when something else is chosen meanwhile', async () => {
            const list = await enter();
            const selection = new FileSelection(list);
            const all = selection.toggleAll();
            expect(selection.gathering()).toBe(true);
            selection.clear();
            await all;

            expect(selection.count()).toBe(0);
            expect(selection.gathering()).toBe(false);
        });
    });
});
