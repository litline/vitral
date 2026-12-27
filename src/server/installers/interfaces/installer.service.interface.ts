import { Installer } from '../../../package';

export interface IInstallerService {
    /** The last one of each format. Empty when GitHub has never answered */
    list(): Promise<Installer[]>;
}
