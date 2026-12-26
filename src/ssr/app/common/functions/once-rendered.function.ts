import { inject, makeStateKey, REQUEST, TransferState } from '@angular/core';

/**
 * Loads something once for both sides: the server renders with it, and the browser starts with the same data instead of
 * asking again. It has to be created where `inject` works
 */
export function onceRendered<T>(name: string, load: () => Promise<T>): () => Promise<T> {
    const state = inject(TransferState);
    const server = !!inject(REQUEST, { optional: true });
    const key = makeStateKey<T | undefined>(name);

    return async () => {
        const known = state.get(key, undefined);

        if (known !== undefined && !server) {
            state.remove(key);

            return known;
        }

        const value = await load();

        if (server) {
            state.set(key, value);
        }

        return value;
    };
}
