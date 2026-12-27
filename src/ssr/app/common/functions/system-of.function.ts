import { Installer } from '@package';

/** Of the device, by the user agent of its browser. Nothing where there is no app, like the ones of Apple */
export function systemOf(userAgent: string): Installer['system'] | undefined {
    // Android also says that it is Linux
    if (/Android/i.test(userAgent)) {
        return 'android';
    }

    if (/Windows NT/i.test(userAgent)) {
        return 'windows';
    }

    return /Linux/i.test(userAgent) ? 'linux' : undefined;
}
