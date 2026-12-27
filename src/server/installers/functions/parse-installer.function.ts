import { Installer } from '../../../package';

/** As `scripts/build-app.sh` names them */
const NAME = /^Vitral_(\d{1,5}\.\d{1,5}\.\d{1,5})_(x64-setup\.exe|amd64\.deb|amd64\.AppImage|arm64\.apk)$/;

const SYSTEMS: Record<Installer['format'], Installer['system']> = {
    exe: 'windows',
    deb: 'linux',
    AppImage: 'linux',
    apk: 'android',
};

export const systemOf = (format: Installer['format']) => SYSTEMS[format];

/** What the name of an installer says. Nothing when it is not one */
export function parseInstaller(name: string): Pick<Installer, 'format' | 'version'> | undefined {
    const [, version, ending] = NAME.exec(name) ?? [];

    return version ? { version, format: ending.split('.').at(-1) as Installer['format'] } : undefined;
}
