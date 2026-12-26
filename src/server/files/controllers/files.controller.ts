import { Request, Response } from 'express';
import { inject, injectable } from 'inversify';

import { FilesQuery } from '../../../package';

import { AuthTokens, IGuard } from '../../auth';
import { currentUser } from '../../auth/functions/current-user.function';
import { ValidateBody, ValidateParams, ValidateQuery } from '../../crosscutting/common/middlewares';
import { ID_PARAMS } from '../../crosscutting/common/schemas/id-params.schema';
import { HTTPResponse, NoContentHTTPResponse } from '../../crosscutting/http-server/classes/responses';
import { EHTTPMethod } from '../../crosscutting/http-server/enums/http-method.enum';
import { IHTTPController, IHTTPRoute } from '../../crosscutting/http-server/interfaces';

import { FilesTokens } from '../files.tokens';
import { IFileService } from '../interfaces/file.service.interface';
import { ILocationService } from '../interfaces/location.service.interface';
import { ITrashService } from '../interfaces/trash.service.interface';
import { IDS_BODY } from '../schemas/ids-body.schema';

const QUERY = {
    type: 'object',
    properties: {
        after: { type: 'string', maxLength: 64 },
        // It arrives as text: from 1 to 200
        limit: { type: 'string', pattern: '^([1-9]\\d?|1\\d\\d|200)$' },
        in: { enum: ['unclassified', 'drafts', 'trash'] },
        folder: ID_PARAMS.properties.id,
        search: { type: 'string', minLength: 1, maxLength: 200 },
    },
    // One place or the other
    not: { required: ['in', 'folder'] },
    additionalProperties: false,
};
const TAGS = { type: 'array', maxItems: 200, items: { type: 'integer', minimum: 1, maximum: 999_999_999 } };
const UPDATE = {
    type: 'object',
    properties: {
        ...IDS_BODY.properties,
        name: { type: 'string', minLength: 1, maxLength: 1024 },
        description: { type: 'string', maxLength: 4000 },
        addTags: TAGS,
        removeTags: TAGS,
    },
    required: ['ids'],
    additionalProperties: false,
};

@injectable()
export class FilesController implements IHTTPController {
    public readonly path = '/files';
    public readonly middlewares;
    public readonly routes: IHTTPRoute[];

    constructor(
        @inject(FilesTokens.IFileService) private readonly fileService: IFileService,
        @inject(FilesTokens.ITrashService) private readonly trashService: Pick<ITrashService, 'delete'>,
        @inject(FilesTokens.ILocationService) private readonly locationService: ILocationService,
        @inject(AuthTokens.IGuard) guard: IGuard,
    ) {
        const id = { before: [new ValidateParams(ID_PARAMS)] };

        this.middlewares = { before: [guard.use] };
        this.routes = [
            {
                method: EHTTPMethod.GET,
                action: this.list.bind(this),
                middlewares: { before: [new ValidateQuery(QUERY)] },
            },
            {
                method: EHTTPMethod.PATCH,
                action: this.update.bind(this),
                middlewares: { before: [new ValidateBody(UPDATE)] },
            },
            { method: EHTTPMethod.DELETE, path: '/:id', action: this.delete.bind(this), middlewares: id },
            { method: EHTTPMethod.POST, path: '/:id/download', action: this.download.bind(this), middlewares: id },
            {
                method: EHTTPMethod.DELETE,
                path: '/:id/location',
                action: this.removeLocation.bind(this),
                middlewares: id,
            },
        ];
    }

    public async list({ query }: Request, response: Response) {
        const { limit, ...rest } = query as Omit<FilesQuery, 'limit'> & { limit?: string };
        const page = await this.fileService.list(currentUser(response).id, {
            ...rest,
            limit: limit ? Number(limit) : undefined,
        });

        await new HTTPResponse(page, {}).reply(response);
    }

    public async update({ body }: Request, response: Response) {
        await this.fileService.update(currentUser(response).id, body);
        await new NoContentHTTPResponse().reply(response);
    }

    public async delete({ params }: Request, response: Response) {
        await this.trashService.delete(currentUser(response).id, params['id'] as string);
        await new NoContentHTTPResponse().reply(response);
    }

    public async download({ params }: Request, response: Response) {
        const download = await this.fileService.download(currentUser(response).id, params['id'] as string);

        await new HTTPResponse(download, {}).reply(response);
    }

    public async removeLocation({ params }: Request, response: Response) {
        await this.locationService.remove(currentUser(response).id, params['id'] as string);
        await new NoContentHTTPResponse().reply(response);
    }
}
