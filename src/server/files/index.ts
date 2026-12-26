import { ContainerModule } from 'inversify';

import { IHTTPController } from '../crosscutting/http-server/interfaces';

import { FilesController } from './controllers/files.controller';
import { FilesTokens } from './files.tokens';
import { IFileService } from './interfaces/file.service.interface';
import { FileService } from './services/file.service';

const filesModule = new ContainerModule(({ bind }) => {
    bind<IFileService>(FilesTokens.IFileService).to(FileService).inSingletonScope();
    bind<IHTTPController>(FilesTokens.IFilesController).to(FilesController);
});

export { filesModule, FilesTokens };
