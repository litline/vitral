import { inject, injectable } from 'inversify';

import { Access, Limits } from '../../../package';

import { AccessTokens, IAccessService } from '../../access';
import { ActivityTokens, IAccessHistoryService } from '../../activity';
import { IPeopleService, IProfileService, IQuotaService, PeopleTokens } from '../../people';
import { joinLimits } from '../../people/functions/join-limits.function';

import { IAdminService } from '../interfaces/admin.service.interface';

const NOTHING: Limits = { quota: null, maxFile: null, maxLinks: null };

@injectable()
export class AdminService implements IAdminService {
    constructor(
        @inject(AccessTokens.IAccessService)
        private readonly accessService: Pick<IAccessService, 'forget' | 'permissions' | 'state'>,
        @inject(ActivityTokens.IAccessHistoryService) private readonly historyService: IAccessHistoryService,
        @inject(PeopleTokens.IPeopleService) private readonly peopleService: Pick<IPeopleService, 'list'>,
        @inject(PeopleTokens.IProfileService) private readonly profileService: Pick<IProfileService, 'all'>,
        @inject(PeopleTokens.IQuotaService) private readonly quotaService: Pick<IQuotaService, 'limits'>,
    ) {}

    public access() {
        return this.read();
    }

    public refresh(actor: string) {
        this.accessService.forget();

        return this.read(actor);
    }

    public async people() {
        const [people, { profiles }, stored, { defaultQuota, maxFile, maxLinks }] = await Promise.all([
            this.peopleService.list(),
            this.accessService.state(),
            this.profileService.all(),
            this.quotaService.limits(),
        ]);

        return people.map((person) => {
            const names = profiles.flatMap(({ name, members }) =>
                members.some(({ id, kind }) =>
                    person.application
                        ? kind === 'application' && id === person.application
                        : kind === 'user' && id === person.id,
                )
                    ? name
                    : [],
            );

            return {
                ...person,
                profiles: names,
                limits: joinLimits(
                    person.own,
                    names.flatMap((name) => stored.get(name)?.limits ?? []),
                    { quota: defaultQuota, maxFile, maxLinks },
                ),
            };
        });
    }

    public async permissions(userId: string) {
        return [...(await this.accessService.permissions(userId))];
    }

    private async read(actor?: string): Promise<Access> {
        const state = await this.accessService.state();

        await this.historyService.see(state, actor);

        // After it, which forgets the profiles that are gone
        const stored = await this.profileService.all();

        return {
            ...state,
            profiles: state.profiles.map((profile) => ({
                ...profile,
                ...(stored.get(profile.name) ?? { limits: NOTHING }),
            })),
        };
    }
}
