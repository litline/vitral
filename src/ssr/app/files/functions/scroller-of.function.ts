/** The part of the screen that moves */
export function scrollerOf(element: HTMLElement): HTMLElement | undefined {
    for (let parent = element.parentElement; parent; parent = parent.parentElement) {
        if (/auto|scroll/.test(getComputedStyle(parent).overflowY)) {
            return parent;
        }
    }

    return undefined;
}
