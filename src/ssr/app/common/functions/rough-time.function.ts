/** How long something will take, as people say it: `12 min`, or `1 h 5 min` */
export function roughTime(seconds: number): string {
    // The estimate moves: one minute more is better than one less
    const minutes = Math.max(1, Math.ceil(seconds / 60));
    const [hours, rest] = [Math.floor(minutes / 60), minutes % 60];

    return [hours && `${hours} h`, rest && `${rest} min`].filter(Boolean).join(' ');
}
