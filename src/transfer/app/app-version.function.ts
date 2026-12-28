import { isApp } from './is-app.function';

/** The one of the app that is installed, which is not the one of the page. Empty in the ones that do not say it */
export async function appVersion(): Promise<string | undefined> {
    if (!isApp()) {
        return undefined;
    }

    const { getVersion } = await import('@tauri-apps/api/app');

    return getVersion().catch(() => '');
}
