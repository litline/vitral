import { Request, Response } from 'express';
import { inject, injectable } from 'inversify';

import { Storage } from '../../../package';

import { ActivityTokens, IActivityService, INote } from '../../activity';
import { AuthTokens, IGuard } from '../../auth';
import { currentUser } from '../../auth/functions/current-user.function';
import { CommonTokens, ILoggerService } from '../../crosscutting/common';
import { ValidateBody, ValidateParams, ValidateQuery } from '../../crosscutting/common/middlewares';
import { ID_PARAMS } from '../../crosscutting/common/schemas/id-params.schema';
import { HTTPResponse, NoContentHTTPResponse } from '../../crosscutting/http-server/classes/responses';
import { EHTTPMethod } from '../../crosscutting/http-server/enums/http-method.enum';
import { IHTTPController, IHTTPRoute } from '../../crosscutting/http-server/interfaces';
import { IPeopleService, IProfileService, IQuotaService, PeopleTokens } from '../../people';
import { IBlockIo, StorageTokens } from '../../storage';

import { AdminTokens } from '../admin.tokens';
import { IAdminService } from '../interfaces/admin.service.interface';

const BYTES = { type: 'integer', minimum: 0, maximum: Number.MAX_SAFE_INTEGER };
const MAYBE_BYTES = { ...BYTES, type: ['integer', 'null'] };
const MAYBE_LINKS = { type: ['integer', 'null'], minimum: 0, maximum: 1_000_000 };
const LIMITS = {
    type: 'object',
    properties: { quota: MAYBE_BYTES, maxFile: MAYBE_BYTES, maxLinks: MAYBE_LINKS },
    required: ['quota', 'maxFile', 'maxLinks'],
    additionalProperties: false,
};
const PROFILE = {
    type: 'object',
    properties: { title: { type: ['string', 'null'], maxLength: 60 }, limits: LIMITS },
    required: ['title', 'limits'],
    additionalProperties: false,
};
const PROFILE_PARAMS = {
    type: 'object',
    properties: { name: { type: 'string', pattern: '^[a-z0-9][a-z0-9-]{0,62}$' } },
    required: ['name'],
    additionalProperties: false,
};
const STORAGE = {
    type: 'object',
    properties: { limit: BYTES, defaultQuota: BYTES, maxFile: MAYBE_BYTES, maxLinks: MAYBE_LINKS },
    minProperties: 1,
    additionalProperties: false,
};
const PAGE = {
    type: 'object',
    properties: { before: { type: 'string', pattern: '^[1-9]\\d{0,14}$' } },
    additionalProperties: false,
};

/**
 * Who uses Vitral, how much, what each one can do and what has been changed. Each part has its own permission, and
 * none of them shows the files of anybody
 */
@injectable()
export class AdminController implements IHTTPController {
    public readonly path = '/admin';
    public readonly routes: IHTTPRoute[];

    constructor(
        @inject(AdminTokens.IAdminService) private readonly adminService: IAdminService,
        @inject(PeopleTokens.IPeopleService) private readonly peopleService: Pick<IPeopleService, 'setLimits'>,
        @inject(PeopleTokens.IProfileService) private readonly profileService: Pick<IProfileService, 'save'>,
        @inject(PeopleTokens.IQuotaService)
        private readonly quotaService: Pick<IQuotaService, 'limits' | 'setLimits' | 'used'>,
        @inject(ActivityTokens.IActivityService) private readonly activityService: IActivityService,
        @inject(StorageTokens.IBlockIo) private readonly blockIo: Pick<IBlockIo, 'stats'>,
        @inject(AuthTokens.IGuard) guard: IGuard,
        @inject(CommonTokens.ILoggerService) private readonly loggerService: ILoggerService,
    ) {
        const id = new ValidateParams(ID_PARAMS);

        this.routes = [
            {
                method: EHTTPMethod.GET,
                path: '/people',
                action: this.people.bind(this),
                middlewares: { before: [guard.can('people:view')] },
            },
            {
                method: EHTTPMethod.PUT,
                path: '/people/:id/limits',
                action: this.setPersonLimits.bind(this),
                middlewares: { before: [guard.can('people:manage'), id, new ValidateBody(LIMITS)] },
            },
            {
                method: EHTTPMethod.GET,
                path: '/people/:id/permissions',
                action: this.permissions.bind(this),
                middlewares: { before: [guard.can('people:view'), id] },
            },
            {
                method: EHTTPMethod.GET,
                path: '/access',
                action: this.access.bind(this),
                middlewares: { before: [guard.can('people:view')] },
            },
            {
                method: EHTTPMethod.POST,
                path: '/access',
                action: this.refresh.bind(this),
                middlewares: { before: [guard.can('members')] },
            },
            {
                method: EHTTPMethod.PUT,
                path: '/profiles/:name',
                action: this.setProfile.bind(this),
                middlewares: {
                    before: [guard.can('configure'), new ValidateParams(PROFILE_PARAMS), new ValidateBody(PROFILE)],
                },
            },
            {
                method: EHTTPMethod.GET,
                path: '/storage',
                action: this.storage.bind(this),
                middlewares: { before: [guard.can('storage:view')] },
            },
            {
                method: EHTTPMethod.PUT,
                path: '/storage',
                action: this.setStorage.bind(this),
                middlewares: { before: [guard.can('storage:manage'), new ValidateBody(STORAGE)] },
            },
            {
                method: EHTTPMethod.GET,
                path: '/activity',
                action: this.activity.bind(this),
                middlewares: { before: [guard.can('activity:view'), new ValidateQuery(PAGE)] },
            },
        ];
    }

    public async people(_request: Request, response: Response) {
        await new HTTPResponse(await this.adminService.people(), {}).reply(response);
    }

    public async setPersonLimits({ params, body }: Request, response: Response) {
        const target = params['id'] as string;

        await this.peopleService.setLimits(target, body);
        await this.note(response, { action: 'person.limits', target, details: body });
        await new NoContentHTTPResponse().reply(response);
    }

    public async permissions({ params }: Request, response: Response) {
        await new HTTPResponse(await this.adminService.permissions(params['id'] as string), {}).reply(response);
    }

    public async access(_request: Request, response: Response) {
        await new HTTPResponse(await this.adminService.access(), {}).reply(response);
    }

    public async refresh(_request: Request, response: Response) {
        await new HTTPResponse(await this.adminService.refresh(currentUser(response).id), {}).reply(response);
    }

    public async setProfile({ params, body }: Request, response: Response) {
        const profile = params['name'] as string;

        await this.profileService.save(profile, body);
        await this.note(response, { action: 'profile.limits', details: { profile, ...body.limits } });
        await new NoContentHTTPResponse().reply(response);
    }

    public async storage(_request: Request, response: Response) {
        const [limits, used, disk] = await Promise.all([
            this.quotaService.limits(),
            this.quotaService.used(),
            // The rest is worth showing without it
            this.blockIo.stats().catch((error: unknown) => {
                this.loggerService.warn('Block IO does not say its space', { error });

                return undefined;
            }),
        ]);
        const storage: Storage = {
            ...limits,
            used,
            ...(disk && { stored: disk.storedSize, free: disk.volumeFreeSize }),
        };

        await new HTTPResponse(storage, {}).reply(response);
    }

    public async setStorage({ body }: Request, response: Response) {
        await this.quotaService.setLimits(body);
        await this.note(response, { action: 'limits.update', details: body });
        await new NoContentHTTPResponse().reply(response);
    }

    public async activity({ query }: Request, response: Response) {
        const before = query['before'] ? Number(query['before']) : undefined;

        await new HTTPResponse(await this.activityService.list(before), {}).reply(response);
    }

    private note(response: Response, note: INote) {
        return this.activityService.note({ actor: currentUser(response).id, ...note });
    }
}
