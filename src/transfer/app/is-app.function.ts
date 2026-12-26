/** Whether this page is in the app, and not in a browser. The app says it before anything runs */
export const isApp = () => !!(globalThis as { isTauri?: boolean }).isTauri;
