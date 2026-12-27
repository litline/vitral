import { Limits } from '../../../package';

const NAMES = ['quota', 'maxFile', 'maxLinks'] as const;

/**
 * The limits that count: the ones of the person, or the most generous of its profiles, or the ones of everybody. A
 * profile that says nothing about one does not count for it
 */
export function joinLimits<T extends Limits>(own: Limits, profiles: Limits[], everybody: T): T {
    const joined = { ...everybody };

    for (const name of NAMES) {
        const said = profiles.flatMap((limits) => limits[name] ?? []);

        joined[name] = own[name] ?? (said.length ? Math.max(...said) : everybody[name]);
    }

    return joined;
}
