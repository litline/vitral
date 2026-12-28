import { Request, Response } from 'express';
import { inject, injectable } from 'inversify';

import { Hue } from '../../../package';

import { AuthTokens, IGuard } from '../../auth';
import { currentUser } from '../../auth/functions/current-user.function';
import { ValidateBody, ValidateParams } from '../../crosscutting/common/middlewares';
import {
    CreatedHTTPResponse,
    HTTPResponse,
    NoContentHTTPResponse,
} from '../../crosscutting/http-server/classes/responses';
import { EHTTPMethod } from '../../crosscutting/http-server/enums/http-method.enum';
import { IHTTPController, IHTTPRoute } from '../../crosscutting/http-server/interfaces';

import { ITagService } from '../interfaces/tag.service.interface';
import { TagsTokens } from '../tags.tokens';

/** The ones of Litline */
const HUES: Hue[] = ['green', 'blue', 'orange', 'pink', 'yellow', 'red', 'gray'];

const PARAMS = {
    type: 'object',
    // It fits in an int of the database
    properties: { id: { type: 'string', pattern: '^[1-9]\\d{0,8}$' } },
    required: ['id'],
};
const TAG = {
    type: 'object',
    properties: { name: { type: 'string', minLength: 1, maxLength: 64 }, hue: { enum: HUES } },
    additionalProperties: false,
};
const IDS = {
    type: 'object',
    properties: {
        ids: {
            type: 'array',
            minItems: 1,
            maxItems: 1000,
            uniqueItems: true,
            items: { type: 'integer', minimum: 1, maximum: 999_999_999 },
        },
    },
    required: ['ids'],
    additionalProperties: false,
};
/** Without a color again, it has the one of its folder */
const CHANGES = {
    ...TAG,
    properties: { ...TAG.properties, hue: { enum: [...HUES, null] } },
    minProperties: 1,
};

@injectable()
export class TagsController implements IHTTPController {
    public readonly path = '/tags';
    public readonly middlewares;
    public readonly routes: IHTTPRoute[];

    constructor(
        @inject(TagsTokens.ITagService) private readonly tagService: ITagService,
        @inject(AuthTokens.IGuard) guard: IGuard,
    ) {
        const params = new ValidateParams(PARAMS);

        this.middlewares = { before: [guard.withApplications.use] };
        this.routes = [
            { method: EHTTPMethod.GET, action: this.list.bind(this) },
            {
                method: EHTTPMethod.POST,
                action: this.create.bind(this),
                middlewares: { before: [new ValidateBody({ ...TAG, required: ['name'] })] },
            },
            {
                method: EHTTPMethod.POST,
                path: '/delete',
                action: this.deleteMany.bind(this),
                middlewares: { before: [new ValidateBody(IDS)] },
            },
            {
                method: EHTTPMethod.PATCH,
                path: '/:id',
                action: this.update.bind(this),
                middlewares: { before: [params, new ValidateBody(CHANGES)] },
            },
            {
                method: EHTTPMethod.DELETE,
                path: '/:id',
                action: this.delete.bind(this),
                middlewares: { before: [params] },
            },
        ];
    }

    public async list(_request: Request, response: Response) {
        await new HTTPResponse(await this.tagService.list(currentUser(response).id), {}).reply(response);
    }

    public async create({ body }: Request, response: Response) {
        await new CreatedHTTPResponse(await this.tagService.create(currentUser(response).id, body)).reply(response);
    }

    public async update({ params, body }: Request, response: Response) {
        await this.tagService.update(currentUser(response).id, Number(params['id']), body);
        await new NoContentHTTPResponse().reply(response);
    }

    public async delete({ params }: Request, response: Response) {
        await this.tagService.delete(currentUser(response).id, [Number(params['id'])]);
        await new NoContentHTTPResponse().reply(response);
    }

    public async deleteMany({ body }: Request, response: Response) {
        await this.tagService.delete(currentUser(response).id, body.ids);
        await new NoContentHTTPResponse().reply(response);
    }
}
