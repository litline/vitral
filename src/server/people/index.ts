import { ContainerModule } from 'inversify';

import { ILimits, IPeopleService, IQuotaService, IUser } from './interfaces';
import { PeopleTokens } from './people.tokens';
import { PeopleService } from './services/people.service';
import { QuotaService } from './services/quota.service';

const peopleModule = new ContainerModule(({ bind }) => {
    bind<IPeopleService>(PeopleTokens.IPeopleService).to(PeopleService).inSingletonScope();
    bind<IQuotaService>(PeopleTokens.IQuotaService).to(QuotaService).inSingletonScope();
});

export { ILimits, IPeopleService, IQuotaService, IUser, peopleModule, PeopleTokens };
