import { Request, Response } from 'express';
import { inject, injectable } from 'inversify';

import { ConnectionSettings, NodeAccess } from '../../../package';

import { AuthTokens, IGuard } from '../../auth';
import { currentActor, currentUser } from '../../auth/functions/current-user.function';
import { CommonTokens, IEnvironmentService } from '../../crosscutting/common';
import { ValidateBody } from '../../crosscutting/common/middlewares';
import { HTTPResponse } from '../../crosscutting/http-server/classes/responses';
import { EHTTPMethod } from '../../crosscutting/http-server/enums/http-method.enum';
import { IHTTPController, IHTTPRoute } from '../../crosscutting/http-server/interfaces';

import { IConnectionService } from '../interfaces/connection.service.interface';
import { TransfersTokens } from '../transfers.tokens';

const DESCRIPTION = {
    type: 'object',
    properties: { sdp: { type: 'string', minLength: 1, maxLength: 65_536 } },
    required: ['sdp'],
    additionalProperties: false,
};

const ENDPOINT = {
    type: 'object',
    properties: { endpoint: { type: 'string', pattern: '^[0-9a-f]{64}$' } },
    required: ['endpoint'],
    additionalProperties: false,
};

@injectable()
export class ConnectionsController implements IHTTPController {
    public readonly path = '/connections';
    public readonly middlewares;
    public readonly routes: IHTTPRoute[];

    constructor(
        @inject(TransfersTokens.IConnectionService) private readonly connectionService: IConnectionService,
        @inject(CommonTokens.IEnvironmentService) private readonly environment: Pick<IEnvironmentService, 'stunUrls'>,
        @inject(AuthTokens.IGuard) guard: IGuard,
    ) {
        this.middlewares = { before: [guard.withApplications.use] };
        this.routes = [
            { method: EHTTPMethod.GET, action: this.settings.bind(this) },
            {
                method: EHTTPMethod.POST,
                action: this.connect.bind(this),
                middlewares: { before: [new ValidateBody(DESCRIPTION)] },
            },
            {
                method: EHTTPMethod.POST,
                path: '/node',
                action: this.node.bind(this),
                // The app of Vitral is only for the people of Vitral
                middlewares: { before: [guard.use, new ValidateBody(ENDPOINT)] },
            },
        ];
    }

    public async settings(_request: Request, response: Response) {
        const settings: ConnectionSettings = {
            available: this.connectionService.available,
            stunUrls: this.environment.stunUrls,
        };

        await new HTTPResponse(settings, {}).reply(response);
    }

    public async connect({ body }: Request, response: Response) {
        const sdp = await this.connectionService.connect(currentActor(response), body.sdp);

        await new HTTPResponse({ sdp }, {}).reply(response);
    }

    public async node({ body }: Request, response: Response) {
        const access: NodeAccess = this.connectionService.access(currentUser(response).id, body.endpoint);

        await new HTTPResponse(access, {}).reply(response);
    }
}
