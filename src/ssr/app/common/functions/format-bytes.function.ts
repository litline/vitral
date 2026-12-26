const UNITS = ['B', 'kB', 'MB', 'GB', 'TB', 'PB'];

/** In powers of 1000, as disks are sold: `3.4 GB` */
export function formatBytes(bytes: number, locale: string): string {
    const power = Math.min(UNITS.length - 1, bytes < 1000 ? 0 : Math.floor(Math.log10(bytes) / 3));
    const value = bytes / 1000 ** power;
    const format = new Intl.NumberFormat(locale, { maximumFractionDigits: power && value < 100 ? 1 : 0 });

    return `${format.format(value)} ${UNITS[power]}`;
}
