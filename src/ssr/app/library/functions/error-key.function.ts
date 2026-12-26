const KNOWN = ['FOLDER_CYCLE', 'FOLDER_EXISTS', 'FOLDER_IN_USE', 'RULE_TOO_LONG', 'TAG_EXISTS', 'TAG_IN_USE'];

/** Text for what the API refused, or the one of any other failure */
export function errorKey(error: unknown) {
    const { code } = error as { code?: string };

    return code && KNOWN.includes(code) ? `library.errors.${code}` : 'error';
}
