import { ContainerModule } from 'inversify';

import { IHTTPController } from '../crosscutting/http-server/interfaces';

import { InstallersController } from './controllers/installers.controller';
import { InstallersTokens } from './installers.tokens';
import { IInstallerService } from './interfaces/installer.service.interface';
import { InstallerService } from './services/installer.service';

const installersModule = new ContainerModule(({ bind }) => {
    bind<IInstallerService>(InstallersTokens.IInstallerService).to(InstallerService).inSingletonScope();
    bind<IHTTPController>(InstallersTokens.IInstallersController).to(InstallersController);
});

export { installersModule, InstallersTokens };
