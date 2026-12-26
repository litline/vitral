import { ContainerModule } from 'inversify';

import { DatabaseTokens } from './database.tokens';
import { IDatabase, IDatabaseService } from './interfaces';
import { DatabaseService } from './services/database.service';

const databaseModule = new ContainerModule(({ bind }) => {
    bind<IDatabaseService>(DatabaseTokens.IDatabase).to(DatabaseService).inSingletonScope();
});

export { databaseModule, DatabaseTokens, IDatabase, IDatabaseService };
