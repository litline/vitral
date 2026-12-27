const UNITS = [
    ['day', 24 * 60 * 60_000],
    ['hour', 60 * 60_000],
    ['minute', 60_000],
] as const;

/** How long ago something happened, as people say it: `hace 2 días`. Less than a minute is now */
export function timeAgo(at: string, locale: string, now = Date.now()) {
    const passed = now - Date.parse(at);
    const format = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });
    const [unit, length] = UNITS.find(([, one]) => passed >= one) ?? ['second', Infinity];

    return format.format(-Math.floor(passed / length) || 0, unit);
}
