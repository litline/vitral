import { Request, Response } from 'express';
import { inject, injectable } from 'inversify';

import { AuthTokens, IGuard } from '../../auth';
import { currentUser } from '../../auth/functions/current-user.function';
import { CommonTokens, ILoggerService } from '../../crosscutting/common';
import { ValidateBody, ValidateParams } from '../../crosscutting/common/middlewares';
import { ID_PARAMS } from '../../crosscutting/common/schemas/id-params.schema';
import { HTTPResponse, NoContentHTTPResponse } from '../../crosscutting/http-server/classes/responses';
import { EHTTPMethod } from '../../crosscutting/http-server/enums/http-method.enum';
import { IHTTPController, IHTTPRoute } from '../../crosscutting/http-server/interfaces';

import { IClaimService } from '../interfaces/claim.service.interface';
import { IShareService } from '../interfaces/share.service.interface';
import { SharesTokens } from '../shares.tokens';

const DECISION = {
    type: 'object',
    properties: { accept: { type: 'boolean' }, answer: { type: 'string', maxLength: 2000, pattern: '\\S' } },
    required: ['accept', 'answer'],
    additionalProperties: false,
};
const SHARING = {
    type: 'object',
    properties: { allowed: { type: 'boolean' } },
    required: ['allowed'],
    additionalProperties: false,
};

/**
 * Who can share, and what is claimed. It is the only place where whoever administrates sees names of files of others:
 * the ones of a link that somebody claimed
 */
@injectable()
export class SharingAdminController implements IHTTPController {
    public readonly path = '/admin';
    public readonly routes: IHTTPRoute[];

    constructor(
        @inject(SharesTokens.IClaimService)
        private readonly claimService: Pick<IClaimService, 'decide' | 'list' | 'unblock'>,
        @inject(SharesTokens.IShareService) private readonly shareService: Pick<IShareService, 'allow'>,
        // In each route: the rest of `/admin` is in another controller, which asks for it too
        @inject(AuthTokens.IGuard) { configure }: IGuard,
        @inject(CommonTokens.ILoggerService) private readonly loggerService: ILoggerService,
    ) {
        const id = new ValidateParams(ID_PARAMS);

        this.routes = [
            {
                method: EHTTPMethod.GET,
                path: '/claims',
                action: this.list.bind(this),
                middlewares: { before: [configure] },
            },
            {
                method: EHTTPMethod.POST,
                path: '/claims/:id/decision',
                action: this.decide.bind(this),
                middlewares: { before: [configure, id, new ValidateBody(DECISION)] },
            },
            {
                method: EHTTPMethod.DELETE,
                path: '/claims/:id/block',
                action: this.unblock.bind(this),
                middlewares: { before: [configure, id] },
            },
            {
                method: EHTTPMethod.PUT,
                path: '/people/:id/sharing',
                action: this.allow.bind(this),
                middlewares: { before: [configure, id, new ValidateBody(SHARING)] },
            },
        ];
    }

    public async list(_request: Request, response: Response) {
        await new HTTPResponse(await this.claimService.list(), {}).reply(response);
    }

    public async decide({ params, body }: Request, response: Response) {
        const target = params['id'] as string;

        await this.claimService.decide(target, body);
        this.audit(response, 'claim.decide', { target, accept: body.accept });
        await new NoContentHTTPResponse().reply(response);
    }

    public async unblock({ params }: Request, response: Response) {
        const target = params['id'] as string;

        await this.claimService.unblock(target);
        this.audit(response, 'claim.unblock', { target });
        await new NoContentHTTPResponse().reply(response);
    }

    public async allow({ params, body }: Request, response: Response) {
        const target = params['id'] as string;

        await this.shareService.allow(target, body.allowed);
        this.audit(response, 'sharing.update', { target, allowed: body.allowed });
        await new NoContentHTTPResponse().reply(response);
    }

    private audit(response: Response, action: string, fields: object) {
        this.loggerService.audit(action, { user: currentUser(response).id, ...fields });
    }
}
