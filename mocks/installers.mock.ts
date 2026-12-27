import { Installer } from '@package';

const getInstaller = (system: Installer['system'], format: Installer['format'], ending: string): Installer => ({
    name: `Vitral_1.4.0_${ending}`,
    system,
    format,
    version: '1.4.0',
    size: 5_600_000,
    publishedAt: '2026-12-26T10:00:00.000Z',
    url: `https://github.com/litline/vitral/releases/download/v1.4.0/Vitral_1.4.0_${ending}`,
});

export const EXE = getInstaller('windows', 'exe', 'x64-setup.exe');
export const DEB = getInstaller('linux', 'deb', 'amd64.deb');
export const APP_IMAGE = getInstaller('linux', 'AppImage', 'amd64.AppImage');
export const APK = getInstaller('android', 'apk', 'arm64.apk');

/** As the API gives them */
export const INSTALLERS = [APP_IMAGE, APK, DEB, EXE];

export const WINDOWS = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/143.0.0.0';
export const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Version/18.0 Safari/605.1.15';
