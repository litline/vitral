import { ContainerModule } from 'inversify';

import { ActivityTokens } from './activity.tokens';
import { IAccessHistoryService } from './interfaces/access-history.service.interface';
import { IActivityService, INote } from './interfaces/activity.service.interface';
import { AccessHistoryService } from './services/access-history.service';
import { ActivityService } from './services/activity.service';

const activityModule = new ContainerModule(({ bind }) => {
    bind<IActivityService>(ActivityTokens.IActivityService).to(ActivityService).inSingletonScope();
    bind<IAccessHistoryService>(ActivityTokens.IAccessHistoryService).to(AccessHistoryService).inSingletonScope();
});

export { activityModule, ActivityTokens, IAccessHistoryService, IActivityService, INote };
