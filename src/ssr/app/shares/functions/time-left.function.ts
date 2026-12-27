const HOUR = 60 * 60_000;
const DAY = 24 * HOUR;
/** The user still has time to do something about it */
const SOON = 3 * DAY;

/** When a link stops working, as people say it: `dentro de 12 días`. And whether it is about to */
export function timeLeft(expiresAt: string, locale: string, now = Date.now()) {
    const left = Date.parse(expiresAt) - now;
    const format = new Intl.RelativeTimeFormat(locale);
    const soon = left < SOON;
    // One less is better than one more when there is little: nobody has to arrive late
    const round = soon ? Math.floor : Math.round;
    const text =
        left >= DAY ? format.format(round(left / DAY), 'day') : format.format(Math.max(1, round(left / HOUR)), 'hour');

    return { text, soon };
}
