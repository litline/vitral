import { Request, Response } from 'express';
import { inject, injectable } from 'inversify';

import { AuthTokens, IGuard } from '../../auth';
import { currentUser } from '../../auth/functions/current-user.function';
import { CommonTokens, ILoggerService } from '../../crosscutting/common';
import { ValidateBody, ValidateParams, ValidateQuery } from '../../crosscutting/common/middlewares';
import { ID_PARAMS } from '../../crosscutting/common/schemas/id-params.schema';
import {
    CreatedHTTPResponse,
    HTTPResponse,
    NoContentHTTPResponse,
} from '../../crosscutting/http-server/classes/responses';
import { EHTTPMethod } from '../../crosscutting/http-server/enums/http-method.enum';
import { IHTTPController, IHTTPRoute } from '../../crosscutting/http-server/interfaces';

import { IShareService } from '../interfaces/share.service.interface';
import { SharesTokens } from '../shares.tokens';

const { id: ID } = ID_PARAMS.properties;
const IDS = { type: 'array', minItems: 1, maxItems: 10_000, uniqueItems: true, items: ID };
const TARGET = { folderId: ID, fileIds: IDS };
const SHARE = {
    title: { type: 'string', minLength: 1, maxLength: 200 },
    note: { type: 'string', maxLength: 500 },
    password: { type: ['string', 'null'], minLength: 4, maxLength: 200 },
    expiresAt: { type: ['string', 'null'], maxLength: 40 },
};
const QUERY = { type: 'object', properties: { file: ID }, additionalProperties: false };
const CHECK = { type: 'object', properties: TARGET, additionalProperties: false };
const CREATE = {
    type: 'object',
    properties: { ...SHARE, ...TARGET },
    required: ['title', 'password', 'expiresAt'],
    additionalProperties: false,
};
const UPDATE = { type: 'object', properties: SHARE, minProperties: 1, additionalProperties: false };
const SOME = { ...IDS, maxItems: 1000 };
const FILES = {
    type: 'object',
    properties: { add: SOME, remove: SOME, keep: SOME },
    minProperties: 1,
    additionalProperties: false,
};

@injectable()
export class SharesController implements IHTTPController {
    public readonly path = '/shares';
    public readonly middlewares;
    public readonly routes: IHTTPRoute[];

    constructor(
        @inject(SharesTokens.IShareService) private readonly shareService: IShareService,
        @inject(AuthTokens.IGuard) guard: IGuard,
        @inject(CommonTokens.ILoggerService) private readonly loggerService: ILoggerService,
    ) {
        const id = new ValidateParams(ID_PARAMS);

        // Whoever can not share anymore still sees its links, and closes them
        const share = guard.can('sharing:manage');

        this.middlewares = { before: [guard.use] };
        this.routes = [
            {
                method: EHTTPMethod.GET,
                action: this.list.bind(this),
                middlewares: { before: [new ValidateQuery(QUERY)] },
            },
            {
                method: EHTTPMethod.POST,
                action: this.create.bind(this),
                middlewares: { before: [share, new ValidateBody(CREATE)] },
            },
            {
                method: EHTTPMethod.POST,
                path: '/check',
                action: this.check.bind(this),
                middlewares: { before: [share, new ValidateBody(CHECK)] },
            },
            {
                method: EHTTPMethod.PATCH,
                path: '/:id',
                action: this.update.bind(this),
                middlewares: { before: [share, id, new ValidateBody(UPDATE)] },
            },
            {
                method: EHTTPMethod.DELETE,
                path: '/:id',
                action: this.close.bind(this),
                middlewares: { before: [id] },
            },
            {
                method: EHTTPMethod.GET,
                path: '/:id/files',
                action: this.files.bind(this),
                middlewares: { before: [id] },
            },
            {
                method: EHTTPMethod.GET,
                path: '/:id/changes',
                action: this.changes.bind(this),
                middlewares: { before: [id] },
            },
            {
                method: EHTTPMethod.PATCH,
                path: '/:id/files',
                action: this.updateFiles.bind(this),
                middlewares: { before: [share, id, new ValidateBody(FILES)] },
            },
        ];
    }

    public async list({ query }: Request, response: Response) {
        const shares = await this.shareService.list(currentUser(response).id, query['file'] as string | undefined);

        await new HTTPResponse(shares, {}).reply(response);
    }

    public async create({ body }: Request, response: Response) {
        const share = await this.shareService.create(currentUser(response).id, body);

        this.audit(response, 'share.create', { share: share.id, files: share.files });
        await new CreatedHTTPResponse(share).reply(response);
    }

    public async check({ body }: Request, response: Response) {
        await new HTTPResponse(await this.shareService.check(currentUser(response).id, body), {}).reply(response);
    }

    public async update({ params, body }: Request, response: Response) {
        await this.shareService.update(currentUser(response).id, params['id'] as string, body);
        await new NoContentHTTPResponse().reply(response);
    }

    public async close({ params }: Request, response: Response) {
        const share = params['id'] as string;

        await this.shareService.close(currentUser(response).id, share);
        this.audit(response, 'share.close', { share });
        await new NoContentHTTPResponse().reply(response);
    }

    public async files({ params }: Request, response: Response) {
        const files = await this.shareService.files(currentUser(response).id, params['id'] as string);

        await new HTTPResponse(files, {}).reply(response);
    }

    public async changes({ params }: Request, response: Response) {
        const changes = await this.shareService.changes(currentUser(response).id, params['id'] as string);

        await new HTTPResponse(changes, {}).reply(response);
    }

    public async updateFiles({ params, body }: Request, response: Response) {
        const share = params['id'] as string;

        await this.shareService.updateFiles(currentUser(response).id, share, body);

        if (body.add) {
            this.audit(response, 'share.add', { share, files: body.add.length });
        }

        await new NoContentHTTPResponse().reply(response);
    }

    private audit(response: Response, action: string, fields: object) {
        this.loggerService.audit(action, { user: currentUser(response).id, ...fields });
    }
}
