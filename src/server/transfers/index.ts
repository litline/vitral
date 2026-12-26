import { ContainerModule } from 'inversify';

import { IHTTPController } from '../crosscutting/http-server/interfaces';

import { ConnectionsController } from './controllers/connections.controller';
import { LinkController } from './controllers/link.controller';
import { IConnectionService } from './interfaces/connection.service.interface';
import { ConnectionService } from './services/connection.service';
import { TransfersTokens } from './transfers.tokens';

const transfersModule = new ContainerModule(({ bind }) => {
    bind<IConnectionService>(TransfersTokens.IConnectionService).to(ConnectionService).inSingletonScope();
    bind<IHTTPController>(TransfersTokens.IConnectionsController).to(ConnectionsController);
    bind<IHTTPController>(TransfersTokens.ILinkController).to(LinkController);
});

export { transfersModule, TransfersTokens };
