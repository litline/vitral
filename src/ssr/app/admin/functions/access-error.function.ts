const TEXTS: Record<number, string> = {
    401: 'admin.errors.session',
    403: 'admin.errors.covered',
    409: 'admin.errors.last',
};

/** Text for what Bia did not let do. Vitral says its own with a code */
export function accessError(error: unknown) {
    const { name, status } = error as { name?: string; status?: number };

    if (name === 'BiaApiError') {
        return TEXTS[status!] ?? 'admin.errors.bia';
    }

    // Without an answer, it did not get there
    return status ? 'error' : 'admin.errors.bia';
}
