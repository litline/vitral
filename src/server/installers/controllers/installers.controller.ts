import { Request, Response } from 'express';
import { inject, injectable } from 'inversify';

import { AuthTokens, IGuard } from '../../auth';
import { HTTPResponse } from '../../crosscutting/http-server/classes/responses';
import { EHTTPMethod } from '../../crosscutting/http-server/enums/http-method.enum';
import { IHTTPController, IHTTPRoute } from '../../crosscutting/http-server/interfaces';

import { InstallersTokens } from '../installers.tokens';
import { IInstallerService } from '../interfaces/installer.service.interface';

/** Android only opens what says that it is an application */
const typeOf = (name: string) =>
    name.endsWith('.apk') ? 'application/vnd.android.package-archive' : 'application/octet-stream';

/** The app, for anybody. Unlike the files of people, it goes through here: it is public, and small */
@injectable()
export class InstallersController implements IHTTPController {
    public readonly path = '/installers';
    public readonly routes: IHTTPRoute[];

    constructor(
        @inject(InstallersTokens.IInstallerService) private readonly installerService: IInstallerService,
        @inject(AuthTokens.IGuard) guard: IGuard,
    ) {
        this.routes = [
            { method: EHTTPMethod.GET, action: this.list.bind(this) },
            { method: EHTTPMethod.GET, path: '/:name', action: this.download.bind(this) },
            {
                method: EHTTPMethod.PUT,
                path: '/:name',
                action: this.publish.bind(this),
                middlewares: { before: [guard.publish] },
            },
        ];
    }

    public async list(_request: Request, response: Response) {
        await new HTTPResponse(await this.installerService.list(), {}).reply(response);
    }

    public async download({ params }: Request, response: Response) {
        const name = String(params['name']);
        const { size, content } = await this.installerService.open(name);
        const answer = new HTTPResponse(content, {});

        answer.headers.push(
            { key: 'Content-Type', value: typeOf(name) },
            { key: 'Content-Length', value: String(size) },
            { key: 'Content-Disposition', value: `attachment; filename="${name}"` },
            // The same version could be published again
            { key: 'Cache-Control', value: 'public, max-age=3600' },
        );
        await answer.reply(response);
    }

    /** The body is the installer as it is */
    public async publish(request: Request, response: Response) {
        const installer = await this.installerService.publish(String(request.params['name']), request);

        await new HTTPResponse(installer, {}).reply(response);
    }
}
