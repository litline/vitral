const KNOWN = ['NOTHING_TO_SHARE', 'SHARE_CLOSED', 'SHARING_OFF', 'TOO_MANY_FILES'];

/** Text for what the API refused, or the one of any other failure */
export function shareError(error: unknown) {
    const { code } = error as { code?: string };

    return code && KNOWN.includes(code) ? `shares.errors.${code}` : 'error';
}
