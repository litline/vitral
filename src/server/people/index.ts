import { ContainerModule } from 'inversify';

import { ILimits, IPeopleService, IPerson, IProfileService, IQuotaService, IUser } from './interfaces';
import { PeopleTokens } from './people.tokens';
import { PeopleService } from './services/people.service';
import { ProfileService } from './services/profile.service';
import { QuotaService } from './services/quota.service';

const peopleModule = new ContainerModule(({ bind }) => {
    bind<IPeopleService>(PeopleTokens.IPeopleService).to(PeopleService).inSingletonScope();
    bind<IProfileService>(PeopleTokens.IProfileService).to(ProfileService).inSingletonScope();
    bind<IQuotaService>(PeopleTokens.IQuotaService).to(QuotaService).inSingletonScope();
});

export { ILimits, IPeopleService, IPerson, IProfileService, IQuotaService, IUser, peopleModule, PeopleTokens };
