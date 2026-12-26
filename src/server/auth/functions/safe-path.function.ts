/** A path of ours, to go back after logging in. Anything else, like the address of another site, is the root */
export function safePath(path: unknown): string {
    if (typeof path !== 'string' || !path.startsWith('/')) {
        return '/';
    }

    const { origin, pathname, search } = new URL(path, 'http://vitral');

    return origin === 'http://vitral' ? `${pathname}${search}` : '/';
}
