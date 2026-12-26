import { ContainerModule } from 'inversify';

import { IHTTPController } from '../crosscutting/http-server/interfaces';

import { FoldersController } from './controllers/folders.controller';
import { FoldersTokens } from './folders.tokens';
import { IFolderService } from './interfaces/folder.service.interface';
import { FolderService } from './services/folder.service';

const foldersModule = new ContainerModule(({ bind }) => {
    bind<IFolderService>(FoldersTokens.IFolderService).to(FolderService).inSingletonScope();
    bind<IHTTPController>(FoldersTokens.IFoldersController).to(FoldersController);
});

export { foldersModule, FoldersTokens, IFolderService };
