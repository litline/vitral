import { Request, Response } from 'express';
import { inject, injectable } from 'inversify';

import { Quota } from '../../../package';

import { HTTPResponse } from '../../crosscutting/http-server/classes/responses';
import { EHTTPMethod } from '../../crosscutting/http-server/enums/http-method.enum';
import { IHTTPController, IHTTPRoute } from '../../crosscutting/http-server/interfaces';
import { IQuotaService, PeopleTokens } from '../../people';

import { AuthTokens } from '../auth.tokens';
import { currentUser } from '../functions/current-user.function';
import { IGuard } from '../interfaces';

/** Other applications need it too, and they have no `/me` */
@injectable()
export class QuotaController implements IHTTPController {
    public readonly path = '/quota';
    public readonly routes: IHTTPRoute[];

    constructor(
        @inject(AuthTokens.IGuard) guard: IGuard,
        @inject(PeopleTokens.IQuotaService) private readonly quotaService: Pick<IQuotaService, 'room'>,
    ) {
        this.routes = [
            {
                method: EHTTPMethod.GET,
                action: this.get.bind(this),
                middlewares: { before: [guard.withApplications.use] },
            },
        ];
    }

    public async get(_request: Request, response: Response) {
        const quota: Quota = await this.quotaService.room(currentUser(response).id);

        await new HTTPResponse(quota, {}).reply(response);
    }
}
