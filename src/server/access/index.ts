import { ContainerModule } from 'inversify';

import { AccessTokens } from './access.tokens';
import { IAccessService, IPermissions } from './interfaces/access.service.interface';
import { AccessService } from './services/access.service';

const accessModule = new ContainerModule(({ bind }) => {
    bind<IAccessService>(AccessTokens.IAccessService).to(AccessService).inSingletonScope();
});

export { accessModule, AccessTokens, IAccessService, IPermissions };
