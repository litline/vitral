import { Request, Response } from 'express';
import { inject, injectable } from 'inversify';

import { Me } from '../../../package';

import { AccessTokens, IAccessService } from '../../access';
import { CommonTokens, IEnvironmentService } from '../../crosscutting/common';
import { ValidateBody } from '../../crosscutting/common/middlewares';
import { HTTPResponse, NoContentHTTPResponse } from '../../crosscutting/http-server/classes/responses';
import { EHTTPMethod } from '../../crosscutting/http-server/enums/http-method.enum';
import { IHTTPController, IHTTPRoute } from '../../crosscutting/http-server/interfaces';
import { IPeopleService, IQuotaService, PeopleTokens } from '../../people';
import type { IClaimService } from '../../shares/interfaces/claim.service.interface';
// Not from its index: its controllers need the guard of this module
import { SharesTokens } from '../../shares/shares.tokens';

import { AuthTokens } from '../auth.tokens';
import { currentUser } from '../functions/current-user.function';
import { IGuard } from '../interfaces';

const UPDATE = {
    type: 'object',
    properties: { removeLocation: { type: 'boolean' } },
    required: ['removeLocation'],
    additionalProperties: false,
};

@injectable()
export class MeController implements IHTTPController {
    public readonly path = '/me';
    public readonly routes: IHTTPRoute[];

    constructor(
        @inject(AuthTokens.IGuard) guard: IGuard,
        @inject(AccessTokens.IAccessService) private readonly accessService: Pick<IAccessService, 'permissions'>,
        @inject(PeopleTokens.IQuotaService) private readonly quotaService: Pick<IQuotaService, 'of'>,
        @inject(PeopleTokens.IPeopleService)
        private readonly peopleService: Pick<IPeopleService, 'setSettings' | 'settings'>,
        @inject(SharesTokens.IClaimService) private readonly claimService: Pick<IClaimService, 'pending'>,
        @inject(CommonTokens.IEnvironmentService) private readonly environment: Pick<IEnvironmentService, 'authUrl'>,
    ) {
        this.routes = [
            { method: EHTTPMethod.GET, action: this.get.bind(this), middlewares: { before: [guard.session] } },
            {
                method: EHTTPMethod.PATCH,
                action: this.update.bind(this),
                middlewares: { before: [guard.use, new ValidateBody(UPDATE)] },
            },
        ];
    }

    public async get(_request: Request, response: Response) {
        const user = currentUser(response);
        const [permissions, { limit, used, maxFile, maxLinks }, settings] = await Promise.all([
            this.accessService.permissions(user.id),
            this.quotaService.of(user.id),
            this.peopleService.settings(user.id),
        ]);
        const me: Me = {
            ...user,
            permissions: [...permissions],
            quota: { limit, used },
            limits: { maxFile, maxLinks },
            ...settings,
            authUrl: this.environment.authUrl,
            ...(permissions.has('claims:view') && { pendingClaims: await this.claimService.pending() }),
        };

        await new HTTPResponse(me, {}).reply(response);
    }

    public async update({ body }: Request, response: Response) {
        await this.peopleService.setSettings(currentUser(response).id, body);
        await new NoContentHTTPResponse().reply(response);
    }
}
