import { BlockIoClient } from '../../../block-io/block-io-client.class';

import { IBlobDeletionService } from './blob-deletion.service.interface';
import { ICleaningService } from './cleaning.service.interface';

type IBlockIo = Pick<BlockIoClient, keyof BlockIoClient>;

export { IBlobDeletionService, IBlockIo, ICleaningService };
