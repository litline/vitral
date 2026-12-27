import { ContainerModule } from 'inversify';

import { IHTTPController } from '../crosscutting/http-server/interfaces';

import { AdminTokens } from './admin.tokens';
import { AdminController } from './controllers/admin.controller';
import { IAdminService } from './interfaces/admin.service.interface';
import { AdminService } from './services/admin.service';

const adminModule = new ContainerModule(({ bind }) => {
    bind<IAdminService>(AdminTokens.IAdminService).to(AdminService).inSingletonScope();
    bind<IHTTPController>(AdminTokens.IAdminController).to(AdminController);
});

export { adminModule, AdminTokens };
