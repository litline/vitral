import { Request, Response } from 'express';
import { inject, injectable } from 'inversify';

import { AuthTokens, IGuard } from '../../auth';
import { currentUser } from '../../auth/functions/current-user.function';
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

const CREATE = {
    type: 'object',
    properties: {
        name: { type: 'string', minLength: 1, maxLength: 1024 },
        size: { type: 'integer', minimum: 0, maximum: Number.MAX_SAFE_INTEGER },
        type: { type: 'string', maxLength: 255 },
        modifiedAt: { type: 'string', pattern: '^\\d{4}-\\d\\d-\\d\\dT\\d\\d:\\d\\d:\\d\\d(\\.\\d+)?Z$' },
    },
    required: ['name', 'size'],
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

        this.middlewares = { before: [guard.use] };
        this.routes = [
            { method: EHTTPMethod.GET, action: this.list.bind(this) },
            {
                method: EHTTPMethod.POST,
                action: this.create.bind(this),
                middlewares: { before: [new ValidateBody(CREATE)] },
            },
            { method: EHTTPMethod.GET, path: '/:id', action: this.get.bind(this), middlewares: id },
            { method: EHTTPMethod.DELETE, path: '/:id', action: this.cancel.bind(this), middlewares: id },
            { method: EHTTPMethod.POST, path: '/:id/complete', action: this.complete.bind(this), middlewares: id },
        ];
    }

    public async list(_request: Request, response: Response) {
        await new HTTPResponse(await this.uploadService.list(currentUser(response).id), {}).reply(response);
    }

    public async create({ body }: Request, response: Response) {
        const upload = await this.uploadService.create(currentUser(response).id, body);

        await new CreatedHTTPResponse(upload).reply(response);
    }

    public async get({ params }: Request, response: Response) {
        const upload = await this.uploadService.get(currentUser(response).id, params['id'] as string);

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
