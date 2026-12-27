import { Request, Response } from 'express';
import { inject, injectable } from 'inversify';

import { ValidateBody, ValidateParams } from '../../crosscutting/common/middlewares';
import { ID_PARAMS } from '../../crosscutting/common/schemas/id-params.schema';
import { HTTPResponse } from '../../crosscutting/http-server/classes/responses';
import { EHTTPMethod } from '../../crosscutting/http-server/enums/http-method.enum';
import { IHTTPController, IHTTPRoute } from '../../crosscutting/http-server/interfaces';

import { IClaimService } from '../interfaces/claim.service.interface';
import { SharesTokens } from '../shares.tokens';

const KEY = {
    type: 'object',
    properties: { key: { type: 'string', minLength: 1, maxLength: 100 } },
    required: ['key'],
    additionalProperties: false,
};

/** For whoever claimed, who has no account: only the private address */
@injectable()
export class ClaimsController implements IHTTPController {
    public readonly path = '/claims';
    public readonly routes: IHTTPRoute[];

    constructor(@inject(SharesTokens.IClaimService) private readonly claimService: Pick<IClaimService, 'status'>) {
        this.routes = [
            {
                method: EHTTPMethod.POST,
                path: '/:id',
                action: this.status.bind(this),
                middlewares: { before: [new ValidateParams(ID_PARAMS), new ValidateBody(KEY)] },
            },
        ];
    }

    public async status({ params, body }: Request, response: Response) {
        await new HTTPResponse(await this.claimService.status(params['id'] as string, body.key), {}).reply(response);
    }
}
