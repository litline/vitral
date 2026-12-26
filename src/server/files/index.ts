import { ContainerModule } from 'inversify';

import { IHTTPController } from '../crosscutting/http-server/interfaces';

import { FilesController } from './controllers/files.controller';
import { TrashController } from './controllers/trash.controller';
import { FilesTokens } from './files.tokens';
import { IFileService } from './interfaces/file.service.interface';
import { ITrashService } from './interfaces/trash.service.interface';
import { FileService } from './services/file.service';
import { TrashService } from './services/trash.service';

const filesModule = new ContainerModule(({ bind }) => {
    bind<IFileService>(FilesTokens.IFileService).to(FileService).inSingletonScope();
    bind<IHTTPController>(FilesTokens.IFilesController).to(FilesController);
    bind<ITrashService>(FilesTokens.ITrashService).to(TrashService).inSingletonScope();
    bind<IHTTPController>(FilesTokens.ITrashController).to(TrashController);
});

export { filesModule, FilesTokens, ITrashService };
