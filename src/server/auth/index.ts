import { ContainerModule } from 'inversify';

import { IHTTPController } from '../crosscutting/http-server/interfaces';

import { AuthTokens } from './auth.tokens';
import { AuthController } from './controllers/auth.controller';
import { MeController } from './controllers/me.controller';
import { QuotaController } from './controllers/quota.controller';
import {
    IAppLoginService,
    IApplicationService,
    ICurrentSession,
    IGuard,
    IOAuthService,
    ISessionService,
} from './interfaces';
import { Guard } from './middlewares/guard.middleware';
import { AppLoginService } from './services/app-login.service';
import { ApplicationService } from './services/application.service';
import { OAuthService } from './services/oauth.service';
import { SessionService } from './services/session.service';

const authModule = new ContainerModule(({ bind }) => {
    bind<IAppLoginService>(AuthTokens.IAppLoginService).to(AppLoginService).inSingletonScope();
    bind<IApplicationService>(AuthTokens.IApplicationService).to(ApplicationService).inSingletonScope();
    bind<IOAuthService>(AuthTokens.IOAuthService).to(OAuthService).inSingletonScope();
    bind<ISessionService>(AuthTokens.ISessionService).to(SessionService).inSingletonScope();
    bind<IGuard>(AuthTokens.IGuard).to(Guard).inSingletonScope();
    bind<IHTTPController>(AuthTokens.IAuthController).to(AuthController);
    bind<IHTTPController>(AuthTokens.IMeController).to(MeController);
    bind<IHTTPController>(AuthTokens.IQuotaController).to(QuotaController);
});

export { authModule, AuthTokens, ICurrentSession, IGuard, ISessionService };
