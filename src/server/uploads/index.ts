import { ContainerModule } from 'inversify';

import { IHTTPController } from '../crosscutting/http-server/interfaces';

import { UploadsController } from './controllers/uploads.controller';
import { IUploadPart, IUploadService } from './interfaces/upload.service.interface';
import { UploadService } from './services/upload.service';
import { UploadsTokens } from './uploads.tokens';

const uploadsModule = new ContainerModule(({ bind }) => {
    bind<IUploadService>(UploadsTokens.IUploadService).to(UploadService).inSingletonScope();
    bind<IHTTPController>(UploadsTokens.IUploadsController).to(UploadsController);
});

export { IUploadPart, IUploadService, uploadsModule, UploadsTokens };
