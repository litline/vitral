import { NextFunction, Request, Response } from 'express';
import { inject, injectable } from 'inversify';
import { createHash, timingSafeEqual } from 'node:crypto';

import { HEARTBEAT, INode, IOffer, IOfferAnswer, IStoredPart, IStoredPartAnswer } from '../../../transfer/protocol/link.type';

import { CommonTokens, IEnvironmentService, ILoggerService } from '../../crosscutting/common';
import { ValidateBody, ValidateParams } from '../../crosscutting/common/middlewares';
import { ID_PARAMS } from '../../crosscutting/common/schemas/id-params.schema';
import {
    HTTPResponse,
    NoContentHTTPResponse,
    UnauthenticatedHTTPResponse,
} from '../../crosscutting/http-server/classes/responses';
import { EHTTPMethod } from '../../crosscutting/http-server/enums/http-method.enum';
import { IHTTPController, IHTTPRoute } from '../../crosscutting/http-server/interfaces';
import { IUploadService, UploadsTokens } from '../../uploads';

import { IConnectionService } from '../interfaces/connection.service.interface';
import { TransfersTokens } from '../transfers.tokens';

const ANSWER = {
    type: 'object',
    properties: { sdp: { type: 'string', minLength: 1, maxLength: 65_536 } },
    additionalProperties: false,
};
const NODE = {
    type: 'object',
    properties: {
        id: { type: 'string', pattern: '^[0-9a-f]{64}$' },
        relay: { type: 'string', maxLength: 300 },
        addresses: { type: 'array', maxItems: 50, items: { type: 'string', maxLength: 100 } },
        relays: { type: 'array', maxItems: 20, items: { type: 'string', maxLength: 300 } },
    },
    required: ['id', 'addresses', 'relays'],
    additionalProperties: false,
};
const PART = {
    type: 'object',
    properties: {
        number: { type: 'integer', minimum: 0 },
        blob: { type: 'string', pattern: '^[0-9a-f]{32}$' },
        size: { type: 'integer', minimum: 1 },
        sha256: { type: 'string', pattern: '^[0-9a-f]{64}$' },
    },
    required: ['number', 'blob', 'size', 'sha256'],
    additionalProperties: false,
};

const hash = (value: string) => createHash('sha256').update(value).digest();

/** For the transfer service, in a port of its own that is never published */
@injectable()
export class LinkController implements IHTTPController {
    public readonly path = '/';
    public readonly middlewares;
    public readonly routes: IHTTPRoute[];

    constructor(
        @inject(TransfersTokens.IConnectionService) private readonly connectionService: IConnectionService,
        @inject(UploadsTokens.IUploadService) private readonly uploadService: Pick<IUploadService, 'addPart'>,
        @inject(CommonTokens.IEnvironmentService)
        private readonly environment: Pick<IEnvironmentService, 'transferSecret'>,
        @inject(CommonTokens.ILoggerService) private readonly loggerService: ILoggerService,
    ) {
        this.middlewares = { before: [{ handle: this.authenticate.bind(this) }] };
        this.routes = [
            { method: EHTTPMethod.GET, path: '/offers', action: this.offers.bind(this) },
            {
                method: EHTTPMethod.POST,
                path: '/answers/:id',
                action: this.answer.bind(this),
                middlewares: { before: [new ValidateParams(ID_PARAMS), new ValidateBody(ANSWER)] },
            },
            {
                method: EHTTPMethod.PUT,
                path: '/node',
                action: this.node.bind(this),
                middlewares: { before: [new ValidateBody(NODE)] },
            },
            {
                method: EHTTPMethod.POST,
                path: '/uploads/:id/parts',
                action: this.part.bind(this),
                middlewares: { before: [new ValidateParams(ID_PARAMS), new ValidateBody(PART)] },
            },
        ];
    }

    public authenticate({ headers }: Request, response: Response, next: NextFunction) {
        const expected = hash(`Bearer ${this.environment.transferSecret}`);

        if (!this.environment.transferSecret || !timingSafeEqual(hash(headers.authorization ?? ''), expected)) {
            new UnauthenticatedHTTPResponse().reply(response);
            return;
        }

        next();
    }

    /** Stays open. Every offer is an event, and the comments say that we are still here */
    public offers(_request: Request, response: Response) {
        const detach = this.connectionService.attach((offer: IOffer) =>
            response.write(`data: ${JSON.stringify(offer)}\n\n`),
        );
        const heartbeat = setInterval(() => response.write(':\n\n'), HEARTBEAT);

        response.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store' });
        response.write(':\n\n');
        this.loggerService.info('Transfer service connected');
        response.on('close', () => {
            clearInterval(heartbeat);
            detach();
            this.loggerService.warn('Transfer service disconnected');
        });
    }

    public async answer({ params, body }: Request, response: Response) {
        this.connectionService.answer(params['id'] as string, (body as IOfferAnswer).sdp);
        await new NoContentHTTPResponse().reply(response);
    }

    public async node({ body }: Request, response: Response) {
        this.connectionService.announce(body as INode);
        await new NoContentHTTPResponse().reply(response);
    }

    public async part({ params, body }: Request, response: Response) {
        const answer: IStoredPartAnswer = {
            needed: await this.uploadService.addPart(params['id'] as string, body as IStoredPart),
        };

        await new HTTPResponse(answer, {}).reply(response);
    }
}
