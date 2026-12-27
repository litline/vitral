import { Request, Response } from 'express';
import { inject, injectable } from 'inversify';

import { AuthTokens, IGuard } from '../../auth';
import { currentActor, currentUser } from '../../auth/functions/current-user.function';
import { ValidateBody, ValidateParams } from '../../crosscutting/common/middlewares';
import { ID_PARAMS } from '../../crosscutting/common/schemas/id-params.schema';
import {
    CreatedHTTPResponse,
    HTTPResponse,
    NoContentHTTPResponse,
} from '../../crosscutting/http-server/classes/responses';
import { EHTTPMethod } from '../../crosscutting/http-server/enums/http-method.enum';
import { IHTTPController, IHTTPRoute } from '../../crosscutting/http-server/interfaces';

import { IUploadService } from '../interfaces/upload.service.interface';
import { UploadsTokens } from '../uploads.tokens';

const PATH = { type: 'string', maxLength: 4096 };
const NAME = { type: 'string', minLength: 1, maxLength: 1024 };
const SIZE = { type: 'integer', minimum: 0, maximum: Number.MAX_SAFE_INTEGER };
const DATE = { type: 'string', pattern: '^\\d{4}-\\d\\d-\\d\\dT\\d\\d:\\d\\d:\\d\\d(\\.\\d+)?Z$' };
const TEXT = { type: 'string', maxLength: 300 };
const NUMBER = { type: 'integer', minimum: 1, maximum: 1e9 };
const METADATA = {
    type: 'object',
    properties: {
        takenAt: { type: 'string', pattern: '^\\d{4}-\\d\\d-\\d\\dT\\d\\d:\\d\\d:\\d\\dZ?$' },
        camera: TEXT,
        width: NUMBER,
        height: NUMBER,
        duration: { type: 'number', minimum: 0, maximum: 1e9 },
        title: TEXT,
        artist: TEXT,
        album: TEXT,
        author: TEXT,
        pages: NUMBER,
    },
    additionalProperties: false,
};
/** What takes out the location is small: more than this would be another thing */
const LOCATION = {
    type: 'array',
    maxItems: 64,
    items: {
        type: 'object',
        properties: { offset: SIZE, data: { type: 'string', maxLength: 8192, pattern: '^[A-Za-z0-9+/]+={0,2}$' } },
        required: ['offset', 'data'],
        additionalProperties: false,
    },
};
const PREPARED = {
    type: 'object',
    properties: {
        name: NAME,
        description: { type: 'string', maxLength: 4000 },
        tagIds: { type: 'array', maxItems: 200, items: { type: 'integer', minimum: 1, maximum: 999_999_999 } },
    },
    required: ['tagIds'],
    additionalProperties: false,
};
const CREATE = {
    type: 'object',
    properties: {
        name: NAME,
        size: SIZE,
        type: { type: 'string', maxLength: 255 },
        modifiedAt: DATE,
        path: PATH,
        metadata: METADATA,
        location: LOCATION,
        prepared: PREPARED,
    },
    required: ['name', 'size'],
    additionalProperties: false,
};
const KNOWN = {
    type: 'object',
    properties: {
        files: {
            type: 'array',
            minItems: 1,
            maxItems: 100,
            items: {
                type: 'object',
                properties: { path: PATH, name: NAME, size: SIZE, modifiedAt: DATE },
                required: ['path', 'name', 'size', 'modifiedAt'],
                additionalProperties: false,
            },
        },
    },
    required: ['files'],
    additionalProperties: false,
};

/** Uploads that have not finished. The bytes go to the transfer service, never through here */
@injectable()
export class UploadsController implements IHTTPController {
    public readonly path = '/uploads';
    public readonly middlewares;
    public readonly routes: IHTTPRoute[];

    constructor(
        @inject(UploadsTokens.IUploadService) private readonly uploadService: IUploadService,
        @inject(AuthTokens.IGuard) guard: IGuard,
    ) {
        const id = { before: [new ValidateParams(ID_PARAMS)] };

        this.middlewares = { before: [guard.withApplications.use] };
        this.routes = [
            { method: EHTTPMethod.GET, action: this.list.bind(this) },
            {
                method: EHTTPMethod.POST,
                action: this.create.bind(this),
                // What was already going can finish
                middlewares: { before: [guard.withApplications.can('uploads:manage'), new ValidateBody(CREATE)] },
            },
            {
                method: EHTTPMethod.POST,
                path: '/known',
                action: this.known.bind(this),
                middlewares: { before: [new ValidateBody(KNOWN)] },
            },
            { method: EHTTPMethod.GET, path: '/:id', action: this.get.bind(this), middlewares: id },
            { method: EHTTPMethod.DELETE, path: '/:id', action: this.cancel.bind(this), middlewares: id },
            { method: EHTTPMethod.POST, path: '/:id/complete', action: this.complete.bind(this), middlewares: id },
        ];
    }

    public async list(_request: Request, response: Response) {
        await new HTTPResponse(await this.uploadService.list(currentUser(response).id, currentActor(response)), {}).reply(response);
    }

    public async create({ body }: Request, response: Response) {
        const upload = await this.uploadService.create(currentUser(response).id, body, currentActor(response));

        await new CreatedHTTPResponse(upload).reply(response);
    }

    public async known({ body }: Request, response: Response) {
        const known = await this.uploadService.known(currentUser(response).id, body.files);

        await new HTTPResponse({ known }, {}).reply(response);
    }

    public async get({ params }: Request, response: Response) {
        const { id } = currentUser(response);
        const upload = await this.uploadService.get(id, params['id'] as string, currentActor(response));

        await new HTTPResponse(upload, {}).reply(response);
    }

    public async cancel({ params }: Request, response: Response) {
        await this.uploadService.cancel(currentUser(response).id, params['id'] as string);
        await new NoContentHTTPResponse().reply(response);
    }

    public async complete({ params }: Request, response: Response) {
        const file = await this.uploadService.complete(currentUser(response).id, params['id'] as string);

        await new HTTPResponse(file, {}).reply(response);
    }
}
