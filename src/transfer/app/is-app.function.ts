/** Whether this page is in the app, and not in a browser. The app says it before anything runs */
export const isApp = () => !!(globalThis as { isTauri?: boolean }).isTauri;

/** Whether it is the one of a phone, which stops what is not seen, and opens files instead of folders */
export const isPhoneApp = () => isApp() && /Android/.test(navigator.userAgent);

/** The one of Linux is WebKitGTK: it loses parts of the page when a screen changes with movement */
export const isLinuxApp = () => isApp() && /Linux/.test(navigator.userAgent) && !isPhoneApp();
