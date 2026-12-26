import { Request, Response } from 'express';
import { inject, injectable } from 'inversify';

import { Storage } from '../../../package';

import { AccessTokens, IAccessService } from '../../access';
import { AuthTokens, IGuard } from '../../auth';
import { currentUser } from '../../auth/functions/current-user.function';
import { CommonTokens, ILoggerService } from '../../crosscutting/common';
import { ValidateBody, ValidateParams } from '../../crosscutting/common/middlewares';
import { ID_PARAMS } from '../../crosscutting/common/schemas/id-params.schema';
import { HTTPResponse, NoContentHTTPResponse } from '../../crosscutting/http-server/classes/responses';
import { EHTTPMethod } from '../../crosscutting/http-server/enums/http-method.enum';
import { IHTTPController, IHTTPRoute } from '../../crosscutting/http-server/interfaces';
import { IPeopleService, IQuotaService, PeopleTokens } from '../../people';
import { IBlockIo, StorageTokens } from '../../storage';

const BYTES = { type: 'integer', minimum: 0, maximum: Number.MAX_SAFE_INTEGER };
const QUOTA = {
    type: 'object',
    properties: { quota: { ...BYTES, type: ['integer', 'null'] } },
    required: ['quota'],
    additionalProperties: false,
};
const LIMITS = {
    type: 'object',
    properties: { limit: BYTES, defaultQuota: BYTES },
    minProperties: 1,
    additionalProperties: false,
};

/** Who uses Vitral, how much, and who gives permission. It never shows the files of anybody */
@injectable()
export class AdminController implements IHTTPController {
    public readonly path = '/admin';
    public readonly middlewares;
    public readonly routes: IHTTPRoute[];

    constructor(
        @inject(PeopleTokens.IPeopleService) private readonly peopleService: IPeopleService,
        @inject(PeopleTokens.IQuotaService) private readonly quotaService: IQuotaService,
        @inject(AccessTokens.IAccessService) private readonly accessService: Pick<IAccessService, 'get'>,
        @inject(StorageTokens.IBlockIo) private readonly blockIo: Pick<IBlockIo, 'stats'>,
        @inject(AuthTokens.IGuard) guard: IGuard,
        @inject(CommonTokens.ILoggerService) private readonly loggerService: ILoggerService,
    ) {
        this.middlewares = { before: [guard.configure] };
        this.routes = [
            { method: EHTTPMethod.GET, path: '/people', action: this.people.bind(this) },
            {
                method: EHTTPMethod.PUT,
                path: '/people/:id/quota',
                action: this.setQuota.bind(this),
                middlewares: { before: [new ValidateParams(ID_PARAMS), new ValidateBody(QUOTA)] },
            },
            { method: EHTTPMethod.GET, path: '/storage', action: this.storage.bind(this) },
            {
                method: EHTTPMethod.PUT,
                path: '/storage',
                action: this.setStorage.bind(this),
                middlewares: { before: [new ValidateBody(LIMITS)] },
            },
            { method: EHTTPMethod.GET, path: '/access', action: this.access.bind(this) },
        ];
    }

    public async people(_request: Request, response: Response) {
        await new HTTPResponse(await this.peopleService.list(), {}).reply(response);
    }

    public async setQuota({ params, body }: Request, response: Response) {
        const id = params['id'] as string;

        await this.peopleService.setQuota(id, body.quota);
        this.audit(response, 'quota.update', { target: id, quota: body.quota });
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
        this.audit(response, 'storage.update', body);
        await new NoContentHTTPResponse().reply(response);
    }

    public async access(_request: Request, response: Response) {
        const access = await this.accessService.get(await this.peopleService.names());

        await new HTTPResponse(access, {}).reply(response);
    }

    private audit(response: Response, action: string, fields: object) {
        this.loggerService.audit(action, { user: currentUser(response).id, ...fields });
    }
}
