import { Request, Response } from 'express';
import { inject, injectable } from 'inversify';

import { AuthTokens, IGuard } from '../../auth';
import { currentUser } from '../../auth/functions/current-user.function';
import { ValidateBody } from '../../crosscutting/common/middlewares';
import { NoContentHTTPResponse } from '../../crosscutting/http-server/classes/responses';
import { EHTTPMethod } from '../../crosscutting/http-server/enums/http-method.enum';
import { IHTTPController, IHTTPRoute } from '../../crosscutting/http-server/interfaces';

import { FilesTokens } from '../files.tokens';
import { ITrashService } from '../interfaces/trash.service.interface';
import { IDS_BODY } from '../schemas/ids-body.schema';

@injectable()
export class TrashController implements IHTTPController {
    public readonly path = '/trash';
    public readonly middlewares;
    public readonly routes: IHTTPRoute[];

    constructor(
        @inject(FilesTokens.ITrashService) private readonly trashService: ITrashService,
        @inject(AuthTokens.IGuard) guard: IGuard,
    ) {
        const ids = { before: [new ValidateBody(IDS_BODY)] };

        this.middlewares = { before: [guard.withApplications.use] };
        this.routes = [
            { method: EHTTPMethod.POST, action: this.add.bind(this), middlewares: ids },
            { method: EHTTPMethod.POST, path: '/restore', action: this.restore.bind(this), middlewares: ids },
            // What is deleted for ever is always decided by a person
            { method: EHTTPMethod.DELETE, action: this.empty.bind(this), middlewares: { before: [guard.use] } },
        ];
    }

    public async add({ body }: Request, response: Response) {
        await this.trashService.add(currentUser(response).id, body.ids);
        await new NoContentHTTPResponse().reply(response);
    }

    public async restore({ body }: Request, response: Response) {
        await this.trashService.restore(currentUser(response).id, body.ids);
        await new NoContentHTTPResponse().reply(response);
    }

    public async empty(_request: Request, response: Response) {
        await this.trashService.empty(currentUser(response).id);
        await new NoContentHTTPResponse().reply(response);
    }
}
