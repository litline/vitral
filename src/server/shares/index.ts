import { ContainerModule } from 'inversify';

import { IHTTPController } from '../crosscutting/http-server/interfaces';

import { ClaimsController } from './controllers/claims.controller';
import { SharedController } from './controllers/shared.controller';
import { SharesController } from './controllers/shares.controller';
import { SharingAdminController } from './controllers/sharing-admin.controller';
import { IClaimService } from './interfaces/claim.service.interface';
import { ILinkService } from './interfaces/link.service.interface';
import { IShareService } from './interfaces/share.service.interface';
import { ISharedService } from './interfaces/shared.service.interface';
import { ClaimService } from './services/claim.service';
import { LinkService } from './services/link.service';
import { ShareService } from './services/share.service';
import { SharedService } from './services/shared.service';
import { SharesTokens } from './shares.tokens';

const sharesModule = new ContainerModule(({ bind }) => {
    bind<IShareService>(SharesTokens.IShareService).to(ShareService).inSingletonScope();
    bind<ISharedService>(SharesTokens.ISharedService).to(SharedService).inSingletonScope();
    bind<ILinkService>(SharesTokens.ILinkService).to(LinkService).inSingletonScope();
    bind<IClaimService>(SharesTokens.IClaimService).to(ClaimService).inSingletonScope();
    bind<IHTTPController>(SharesTokens.ISharesController).to(SharesController);
    bind<IHTTPController>(SharesTokens.ISharedController).to(SharedController);
    bind<IHTTPController>(SharesTokens.IClaimsController).to(ClaimsController);
    bind<IHTTPController>(SharesTokens.ISharingAdminController).to(SharingAdminController);
});

export { IClaimService, sharesModule, SharesTokens };
