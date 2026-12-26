import { Request, Response } from 'express';
import { inject, injectable } from 'inversify';

import { Me } from '../../../package';

import { AccessTokens, IAccessService } from '../../access';
import { CommonTokens, IEnvironmentService } from '../../crosscutting/common';
import { HTTPResponse } from '../../crosscutting/http-server/classes/responses';
import { EHTTPMethod } from '../../crosscutting/http-server/enums/http-method.enum';
import { IHTTPController, IHTTPRoute } from '../../crosscutting/http-server/interfaces';
import { IQuotaService, PeopleTokens } from '../../people';

import { AuthTokens } from '../auth.tokens';
import { currentUser } from '../functions/current-user.function';
import { IGuard } from '../interfaces';

@injectable()
export class MeController implements IHTTPController {
    public readonly path = '/me';
    public readonly routes: IHTTPRoute[];

    constructor(
        @inject(AuthTokens.IGuard) guard: IGuard,
        @inject(AccessTokens.IAccessService) private readonly accessService: Pick<IAccessService, 'permissions'>,
        @inject(PeopleTokens.IQuotaService) private readonly quotaService: Pick<IQuotaService, 'of'>,
        @inject(CommonTokens.IEnvironmentService) private readonly environment: Pick<IEnvironmentService, 'authUrl'>,
    ) {
        this.routes = [
            { method: EHTTPMethod.GET, action: this.get.bind(this), middlewares: { before: [guard.session] } },
        ];
    }

    public async get(_request: Request, response: Response) {
        const user = currentUser(response);
        const [permissions, quota] = await Promise.all([
            this.accessService.permissions(user.id),
            this.quotaService.of(user.id),
        ]);
        const me: Me = { ...user, permissions, quota, authUrl: this.environment.authUrl };

        await new HTTPResponse(me, {}).reply(response);
    }
}
