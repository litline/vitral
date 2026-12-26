const UNITS: Record<string, number> = {
    '': 1,
    kb: 1e3,
    mb: 1e6,
    gb: 1e9,
    tb: 1e12,
    kib: 2 ** 10,
    mib: 2 ** 20,
    gib: 2 ** 30,
    tib: 2 ** 40,
};

/** `20GB` or `20GiB` in bytes. A value that is not understood stops the start: it is better than to ignore it */
export function parseSize(value: string): number {
    const [, number, unit] = /^\s*(\d+(?:\.\d+)?)\s*([a-z]*)\s*$/i.exec(value) ?? [];
    const factor = UNITS[unit?.toLowerCase()];

    if (!factor) {
        throw new Error(`"${value}" is not a size. Something like 20GB was expected`);
    }

    return Math.round(Number(number) * factor);
}
