import { Request, Response } from 'express';
import { inject, injectable } from 'inversify';

import { HTTPResponse } from '../../crosscutting/http-server/classes/responses';
import { EHTTPMethod } from '../../crosscutting/http-server/enums/http-method.enum';
import { IHTTPController, IHTTPRoute } from '../../crosscutting/http-server/interfaces';

import { InstallersTokens } from '../installers.tokens';
import { IInstallerService } from '../interfaces/installer.service.interface';

/** Which installers of the app there are, for anybody. They are downloaded from GitHub, never from here */
@injectable()
export class InstallersController implements IHTTPController {
    public readonly path = '/installers';
    public readonly routes: IHTTPRoute[] = [{ method: EHTTPMethod.GET, action: this.list.bind(this) }];

    constructor(@inject(InstallersTokens.IInstallerService) private readonly installerService: IInstallerService) {}

    public async list(_request: Request, response: Response) {
        await new HTTPResponse(await this.installerService.list(), {}).reply(response);
    }
}
