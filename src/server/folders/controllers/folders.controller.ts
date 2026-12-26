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

import { FoldersTokens } from '../folders.tokens';
import { IFolderService } from '../interfaces/folder.service.interface';

const FOLDER_ID = ID_PARAMS.properties.id;
const object = (properties: Record<string, object>) => ({
    type: 'object',
    properties,
    required: Object.keys(properties),
    additionalProperties: false,
});
const ITEMS = {
    type: 'array',
    maxItems: 50,
    items: { oneOf: [object({ tag: { type: 'integer', minimum: 1, maximum: 999_999_999 } }), object({ folder: FOLDER_ID })] },
};
const FOLDER = {
    type: 'object',
    properties: {
        name: { type: 'string', minLength: 1, maxLength: 128 },
        parentId: { oneOf: [FOLDER_ID, { type: 'null' }] },
        rule: object({
            all: { type: 'array', maxItems: 20, items: object({ any: { ...ITEMS, minItems: 1 } }) },
            none: ITEMS,
        }),
    },
    additionalProperties: false,
};

@injectable()
export class FoldersController implements IHTTPController {
    public readonly path = '/folders';
    public readonly middlewares;
    public readonly routes: IHTTPRoute[];

    constructor(
        @inject(FoldersTokens.IFolderService) private readonly folderService: IFolderService,
        @inject(AuthTokens.IGuard) guard: IGuard,
    ) {
        const params = new ValidateParams(ID_PARAMS);

        this.middlewares = { before: [guard.use] };
        this.routes = [
            { method: EHTTPMethod.GET, action: this.list.bind(this) },
            {
                method: EHTTPMethod.POST,
                action: this.create.bind(this),
                middlewares: {
                    before: [new ValidateBody({ ...FOLDER, required: ['name', 'parentId', 'rule'] })],
                },
            },
            {
                method: EHTTPMethod.PATCH,
                path: '/:id',
                action: this.update.bind(this),
                middlewares: { before: [params, new ValidateBody({ ...FOLDER, minProperties: 1 })] },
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
        await new HTTPResponse(await this.folderService.list(currentUser(response).id), {}).reply(response);
    }

    public async create({ body }: Request, response: Response) {
        const folder = await this.folderService.create(currentUser(response).id, body);

        await new CreatedHTTPResponse(folder).reply(response);
    }

    public async update({ params, body }: Request, response: Response) {
        await this.folderService.update(currentUser(response).id, params['id'] as string, body);
        await new NoContentHTTPResponse().reply(response);
    }

    public async delete({ params }: Request, response: Response) {
        await this.folderService.delete(currentUser(response).id, params['id'] as string);
        await new NoContentHTTPResponse().reply(response);
    }
}
