import { ContainerModule } from 'inversify';

import { IHTTPController } from '../crosscutting/http-server/interfaces';

import { AdminTokens } from './admin.tokens';
import { AdminController } from './controllers/admin.controller';

const adminModule = new ContainerModule(({ bind }) => {
    bind<IHTTPController>(AdminTokens.IAdminController).to(AdminController);
});

export { adminModule, AdminTokens };
