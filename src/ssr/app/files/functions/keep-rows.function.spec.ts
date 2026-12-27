import { keepRows } from './keep-rows.function';

/** jsdom does not measure anything: each row is 40 high */
function getList(...names: string[]) {
    document.body.innerHTML = '<div style="overflow-y: auto"><section><table></table></section></div>';
    const scroller = document.body.firstElementChild as HTMLElement;
    const host = scroller.firstElementChild as HTMLElement;
    const table = host.firstElementChild!;
    const rows = () => [...table.children];
    const add = (name: string, before: Element | null = null) => {
        const row = document.createElement('tr');
        row.setAttribute('ll-row', '');
        row.id = name;
        row.getBoundingClientRect = () => new DOMRect(0, rows().indexOf(row) * 40 - scroller.scrollTop, 100, 40);
        table.insertBefore(row, before);

        return row;
    };
    scroller.getBoundingClientRect = () => new DOMRect(0, 0, 100, 80);
    names.forEach((name) => add(name));

    return { scroller, host, add, rows };
}

describe('keepRows', () => {
    const stub = (alone: boolean) => vi.stubGlobal('CSS', { supports: () => alone });

    afterEach(() => {
        vi.unstubAllGlobals();
        document.body.replaceChildren();
    });

    it('should leave what is seen where it was when something appears above', () => {
        stub(false);
        const { scroller, host, add, rows } = getList('a', 'b', 'c', 'd');
        scroller.scrollTop = 50;
        const stay = keepRows(host)!;
        add('new', rows()[0]);
        stay();

        expect(scroller.scrollTop).toBe(90);
    });

    it('should follow the next one when the first that was seen has gone', () => {
        stub(false);
        const { scroller, host, rows } = getList('a', 'b', 'c', 'd');
        scroller.scrollTop = 50;
        const stay = keepRows(host)!;
        rows()[1].remove();
        stay();

        expect(scroller.scrollTop).toBe(10);
    });

    it('should not touch another list', () => {
        stub(false);
        const { scroller, host, add, rows } = getList('a', 'b');
        scroller.scrollTop = 10;
        const stay = keepRows(host)!;
        rows().forEach((row) => row.remove());
        add('z');
        stay();

        expect(scroller.scrollTop).toBe(10);
    });

    it('should do nothing at the top, where the browser does it alone, or where nothing moves', () => {
        stub(false);
        const { scroller, host } = getList('a');
        expect(keepRows(host)).toBeUndefined();
        expect(keepRows(document.createElement('div'))).toBeUndefined();

        scroller.scrollTop = 10;
        stub(true);
        expect(keepRows(host)).toBeUndefined();
    });
});
