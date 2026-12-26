import { ContainerModule } from 'inversify';

import { BlockIoClient } from '../../block-io/block-io-client.class';

import { CommonTokens, IEnvironmentService } from '../crosscutting/common';

import { IBlobDeletionService, IBlockIo, ICleaningService } from './interfaces';
import { BlobDeletionService } from './services/blob-deletion.service';
import { CleaningService } from './services/cleaning.service';
import { StorageTokens } from './storage.tokens';

const storageModule = new ContainerModule(({ bind }) => {
    bind<IBlockIo>(StorageTokens.IBlockIo)
        .toDynamicValue((context) => {
            const { blockIoUrl, blockIoToken } = context.get<IEnvironmentService>(CommonTokens.IEnvironmentService);

            return new BlockIoClient(blockIoUrl, blockIoToken);
        })
        .inSingletonScope();
    bind<IBlobDeletionService>(StorageTokens.IBlobDeletionService).to(BlobDeletionService).inSingletonScope();
    bind<ICleaningService>(StorageTokens.ICleaningService).to(CleaningService).inSingletonScope();
});

export { IBlobDeletionService, IBlockIo, ICleaningService, storageModule, StorageTokens };
