import { scrollerOf } from './scroller-of.function';

/**
 * What the user is looking at stays where it is when something appears above it. Browsers do it
 * alone, but not when the rows that are not seen are only room, nor the engine of the app in Linux. It is called before
 * the change, and what it returns, after it
 */
export function keepRows(host: HTMLElement): (() => void) | undefined {
    // The server has nothing to move
    const scroller = typeof getComputedStyle === 'undefined' ? undefined : scrollerOf(host);

    // At the top, what is new has to be seen
    if (!scroller?.scrollTop) {
        return undefined;
    }

    const { top, bottom } = scroller.getBoundingClientRect();
    const seen = [...host.querySelectorAll('tr[ll-row]')]
        .map((row) => ({ row, place: row.getBoundingClientRect() }))
        .filter(({ place }) => place.bottom > top && place.top < bottom);

    return () => {
        // The first ones may have gone
        const kept = seen.find(({ row }) => host.contains(row));

        if (kept) {
            scroller.scrollTop += kept.row.getBoundingClientRect().top - kept.place.top;
        }
    };
}
