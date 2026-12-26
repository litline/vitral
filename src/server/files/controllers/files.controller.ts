import { Request, Response } from 'express';
import { inject, injectable } from 'inversify';

import { AuthTokens, IGuard } from '../../auth';
import { currentUser } from '../../auth/functions/current-user.function';
import { ValidateParams, ValidateQuery } from '../../crosscutting/common/middlewares';
import { ID_PARAMS } from '../../crosscutting/common/schemas/id-params.schema';
import { HTTPResponse, NoContentHTTPResponse } from '../../crosscutting/http-server/classes/responses';
import { EHTTPMethod } from '../../crosscutting/http-server/enums/http-method.enum';
import { IHTTPController, IHTTPRoute } from '../../crosscutting/http-server/interfaces';

import { FilesTokens } from '../files.tokens';
import { IFileService } from '../interfaces/file.service.interface';

const QUERY = {
    type: 'object',
    properties: {
        after: { type: 'string', maxLength: 64 },
        // It arrives as text: from 1 to 200
        limit: { type: 'string', pattern: '^([1-9]\\d?|1\\d\\d|200)$' },
    },
    additionalProperties: false,
};

@injectable()
export class FilesController implements IHTTPController {
    public readonly path = '/files';
    public readonly middlewares;
    public readonly routes: IHTTPRoute[];

    constructor(
        @inject(FilesTokens.IFileService) private readonly fileService: IFileService,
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
            { method: EHTTPMethod.DELETE, path: '/:id', action: this.delete.bind(this), middlewares: id },
            { method: EHTTPMethod.POST, path: '/:id/download', action: this.download.bind(this), middlewares: id },
        ];
    }

    public async list({ query }: Request, response: Response) {
        const { after, limit } = query as { after?: string; limit?: string };
        const page = await this.fileService.list(currentUser(response).id, {
            after,
            limit: limit ? Number(limit) : undefined,
        });

        await new HTTPResponse(page, {}).reply(response);
    }

    public async delete({ params }: Request, response: Response) {
        await this.fileService.delete(currentUser(response).id, params['id'] as string);
        await new NoContentHTTPResponse().reply(response);
    }

    public async download({ params }: Request, response: Response) {
        const download = await this.fileService.download(currentUser(response).id, params['id'] as string);

        await new HTTPResponse(download, {}).reply(response);
    }
}
