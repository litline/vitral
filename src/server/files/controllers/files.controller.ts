import { Request, Response } from 'express';
import { inject, injectable } from 'inversify';

import { FilesQuery } from '../../../package';
import { PART_SIZE } from '../../../transfer/protocol/parts.function';

import { AuthTokens, IGuard } from '../../auth';
import { currentActor, currentUser } from '../../auth/functions/current-user.function';
import { HTTPError } from '../../crosscutting/common/errors/http-error';
import { ValidateBody, ValidateParams, ValidateQuery } from '../../crosscutting/common/middlewares';
import { ID_PARAMS } from '../../crosscutting/common/schemas/id-params.schema';
import { HTTPResponse, NoContentHTTPResponse } from '../../crosscutting/http-server/classes/responses';
import { EHTTPMethod } from '../../crosscutting/http-server/enums/http-method.enum';
import { IHTTPController, IHTTPRoute } from '../../crosscutting/http-server/interfaces';

import { RULE } from '../../folders/schemas/rule.schema';

import { FilesTokens } from '../files.tokens';
import { IFileService } from '../interfaces/file.service.interface';
import { ILocationService } from '../interfaces/location.service.interface';
import { ITrashService } from '../interfaces/trash.service.interface';
import { IDS_BODY } from '../schemas/ids-body.schema';

const QUERY = {
    type: 'object',
    properties: {
        after: { type: 'string', maxLength: 64 },
        // They arrive as text: from 1 to 1000
        limit: { type: 'string', pattern: '^([1-9]\\d{0,2}|1000)$' },
        offset: { type: 'string', pattern: '^\\d{1,9}$' },
        around: ID_PARAMS.properties.id,
        in: { enum: ['unclassified', 'drafts', 'trash'] },
        folder: ID_PARAMS.properties.id,
        search: { type: 'string', minLength: 1, maxLength: 200 },
    },
    not: {
        anyOf: [
            // One place or the other
            { required: ['in', 'folder'] },
            // It already says where it begins
            { required: ['after', 'offset'] },
            { required: ['after', 'around'] },
        ],
    },
    additionalProperties: false,
};
/** The same, without a place: the rule says it, and it does not have to be of any folder */
const SEARCH = {
    type: 'object',
    properties: {
        rule: RULE,
        after: QUERY.properties.after,
        limit: { type: 'integer', minimum: 1, maximum: 1000 },
        search: QUERY.properties.search,
    },
    required: ['rule'],
    additionalProperties: false,
};
/** It arrives as text */
const PARTS = {
    type: 'object',
    properties: { partSize: { type: 'string', pattern: '^[1-9]\\d{4,7}$' } },
    additionalProperties: false,
};
/** With less, saying it would be more than the bytes. With more, it would not fit in the transfer service */
const SMALLEST_PART = 16 * 1024;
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
        const params = new ValidateParams(ID_PARAMS);
        // What can not be undone is always decided by a person
        const id = { before: [guard.use, params] };

        this.middlewares = { before: [guard.withApplications.use] };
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
            {
                method: EHTTPMethod.POST,
                path: '/search',
                action: this.search.bind(this),
                middlewares: { before: [new ValidateBody(SEARCH)] },
            },
            { method: EHTTPMethod.DELETE, path: '/:id', action: this.delete.bind(this), middlewares: id },
            {
                method: EHTTPMethod.POST,
                path: '/:id/download',
                action: this.download.bind(this),
                middlewares: { before: [params, new ValidateQuery(PARTS)] },
            },
            {
                method: EHTTPMethod.DELETE,
                path: '/:id/location',
                action: this.removeLocation.bind(this),
                middlewares: id,
            },
        ];
    }

    public async list({ query }: Request, response: Response) {
        const { limit, offset, ...rest } = query as Omit<FilesQuery, 'limit' | 'offset'> & {
            limit?: string;
            offset?: string;
        };
        const page = await this.fileService.list(currentUser(response).id, {
            ...rest,
            limit: limit ? Number(limit) : undefined,
            offset: offset ? Number(offset) : undefined,
        });

        await new HTTPResponse(page, {}).reply(response);
    }

    public async search({ body }: Request, response: Response) {
        await new HTTPResponse(await this.fileService.list(currentUser(response).id, body), {}).reply(response);
    }

    public async update({ body }: Request, response: Response) {
        await this.fileService.update(currentUser(response).id, body);
        await new NoContentHTTPResponse().reply(response);
    }

    public async delete({ params }: Request, response: Response) {
        await this.trashService.delete(currentUser(response).id, params['id'] as string);
        await new NoContentHTTPResponse().reply(response);
    }

    public async download({ params, query }: Request, response: Response) {
        const partSize = query['partSize'] ? Number(query['partSize']) : PART_SIZE;

        if (partSize < SMALLEST_PART || partSize > PART_SIZE) {
            throw new HTTPError(400, 'BAD_REQUEST', `"partSize" goes from ${SMALLEST_PART} to ${PART_SIZE}`);
        }

        const download = await this.fileService.download(currentUser(response).id, params['id'] as string, {
            actor: currentActor(response),
            partSize,
        });

        await new HTTPResponse(download, {}).reply(response);
    }

    public async removeLocation({ params }: Request, response: Response) {
        await this.locationService.remove(currentUser(response).id, params['id'] as string);
        await new NoContentHTTPResponse().reply(response);
    }
}
