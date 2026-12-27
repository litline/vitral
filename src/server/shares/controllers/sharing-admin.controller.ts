import { Request, Response } from 'express';
import { inject, injectable } from 'inversify';

import { ActivityTokens, IActivityService, INote } from '../../activity';
import { AuthTokens, IGuard } from '../../auth';
import { currentUser } from '../../auth/functions/current-user.function';
import { ValidateBody, ValidateParams } from '../../crosscutting/common/middlewares';
import { ID_PARAMS } from '../../crosscutting/common/schemas/id-params.schema';
import { HTTPResponse, NoContentHTTPResponse } from '../../crosscutting/http-server/classes/responses';
import { EHTTPMethod } from '../../crosscutting/http-server/enums/http-method.enum';
import { IHTTPController, IHTTPRoute } from '../../crosscutting/http-server/interfaces';

import { IClaimService } from '../interfaces/claim.service.interface';
import { ILinkService } from '../interfaces/link.service.interface';
import { SharesTokens } from '../shares.tokens';

const DECISION = {
    type: 'object',
    properties: { accept: { type: 'boolean' }, answer: { type: 'string', maxLength: 2000, pattern: '\\S' } },
    required: ['accept', 'answer'],
    additionalProperties: false,
};
const CLOSE = {
    type: 'object',
    properties: { reason: { type: 'string', maxLength: 2000 } },
    additionalProperties: false,
};

/**
 * Links of everybody, and what is claimed. It is the only place where whoever administrates sees names of files of
 * others: the ones of a link that somebody claimed
 */
@injectable()
export class SharingAdminController implements IHTTPController {
    public readonly path = '/admin';
    public readonly routes: IHTTPRoute[];

    constructor(
        @inject(SharesTokens.IClaimService)
        private readonly claimService: Pick<IClaimService, 'decide' | 'list' | 'unblock'>,
        @inject(SharesTokens.ILinkService) private readonly linkService: ILinkService,
        @inject(ActivityTokens.IActivityService) private readonly activityService: Pick<IActivityService, 'note'>,
        @inject(AuthTokens.IGuard) guard: IGuard,
    ) {
        const id = new ValidateParams(ID_PARAMS);

        this.routes = [
            {
                method: EHTTPMethod.GET,
                path: '/claims',
                action: this.list.bind(this),
                middlewares: { before: [guard.can('claims:view')] },
            },
            {
                method: EHTTPMethod.POST,
                path: '/claims/:id/decision',
                action: this.decide.bind(this),
                middlewares: { before: [guard.can('claims:manage'), id, new ValidateBody(DECISION)] },
            },
            {
                method: EHTTPMethod.DELETE,
                path: '/claims/:id/block',
                action: this.unblock.bind(this),
                middlewares: { before: [guard.can('claims:manage'), id] },
            },
            {
                method: EHTTPMethod.GET,
                path: '/links',
                action: this.links.bind(this),
                middlewares: { before: [guard.can('links:view')] },
            },
            {
                method: EHTTPMethod.POST,
                path: '/links/:id/close',
                action: this.closeLink.bind(this),
                middlewares: { before: [guard.can('links:manage'), id, new ValidateBody(CLOSE)] },
            },
            {
                method: EHTTPMethod.POST,
                path: '/people/:id/links',
                action: this.closeLinksOf.bind(this),
                middlewares: { before: [guard.can('links:manage'), id, new ValidateBody(CLOSE)] },
            },
        ];
    }

    public async list(_request: Request, response: Response) {
        await new HTTPResponse(await this.claimService.list(), {}).reply(response);
    }

    public async decide({ params, body }: Request, response: Response) {
        const claim = params['id'] as string;
        const { owner, title } = await this.claimService.decide(claim, body);
        const details = { claim, title, accept: body.accept };

        await this.note(response, { action: 'claim.decide', target: owner, details });
        await new NoContentHTTPResponse().reply(response);
    }

    public async unblock({ params }: Request, response: Response) {
        const claim = params['id'] as string;
        const { owner, title } = await this.claimService.unblock(claim);

        await this.note(response, { action: 'claim.unblock', target: owner, details: { claim, title } });
        await new NoContentHTTPResponse().reply(response);
    }

    public async links(_request: Request, response: Response) {
        await new HTTPResponse(await this.linkService.list(), {}).reply(response);
    }

    public async closeLink({ params, body }: Request, response: Response) {
        const link = params['id'] as string;
        const { owner, title } = await this.linkService.close(link, body.reason);

        await this.note(response, { action: 'link.close', target: owner, details: { link, title } });
        await new NoContentHTTPResponse().reply(response);
    }

    public async closeLinksOf({ params, body }: Request, response: Response) {
        const target = params['id'] as string;
        const count = await this.linkService.closeOf(target, body.reason);

        await this.note(response, { action: 'person.links', target, details: { count } });
        await new NoContentHTTPResponse().reply(response);
    }

    private note(response: Response, note: INote) {
        return this.activityService.note({ actor: currentUser(response).id, ...note });
    }
}
