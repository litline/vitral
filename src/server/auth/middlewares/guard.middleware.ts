import { NextFunction, Request, Response } from 'express';
import { inject, injectable } from 'inversify';

import { AccessTokens, IAccessService } from '../../access';
import { CommonTokens, IEnvironmentService } from '../../crosscutting/common';
import { ForbiddenHTTPResponse, UnauthenticatedHTTPResponse } from '../../crosscutting/http-server/classes/responses';
import { IHTTPMiddleware } from '../../crosscutting/http-server/interfaces';

import { AuthTokens } from '../auth.tokens';
import { SESSION_COOKIE } from '../consts/cookies.const';
import { cookie, readCookie } from '../functions/cookies.function';
import { IGuard, IOAuthService, ISessionService } from '../interfaces';

/** What a client of Hydra needs to publish */
const PUBLISH = 'vitral.publish';

/** Who can call a route. Express answers 500 if it can not be checked: nobody enters by mistake */
@injectable()
export class Guard implements IGuard {
    public readonly session: IHTTPMiddleware;
    public readonly use: IHTTPMiddleware;
    public readonly configure: IHTTPMiddleware;
    public readonly publish: IHTTPMiddleware;

    constructor(
        @inject(AuthTokens.ISessionService) private readonly sessionService: Pick<ISessionService, 'get'>,
        @inject(AccessTokens.IAccessService) private readonly accessService: Pick<IAccessService, 'permissions'>,
        @inject(CommonTokens.IEnvironmentService) private readonly environment: Pick<IEnvironmentService, 'publicUrl'>,
        @inject(AuthTokens.IOAuthService) private readonly oauthService: Pick<IOAuthService, 'allows'>,
    ) {
        this.session = this.for();
        this.use = this.for('use');
        this.configure = this.for('configure');
        this.publish = this.machine(PUBLISH);
    }

    /** `Authorization: Basic`, the same as the registry of images */
    private machine(scope: string): IHTTPMiddleware {
        return {
            handle: async ({ headers }: Request, response: Response, next: NextFunction) => {
                const [, credentials = ''] = /^Basic ([\w+/]+=*)$/i.exec(headers.authorization ?? '') ?? [];
                const [, id, secret] = /^([^:]+):(.+)$/.exec(Buffer.from(credentials, 'base64').toString()) ?? [];

                if (!id || !(await this.oauthService.allows(id, secret, scope))) {
                    new UnauthenticatedHTTPResponse(`A client with the scope ${scope} is required.`).reply(response);
                    return;
                }

                next();
            },
        };
    }

    private for(permission?: 'use' | 'configure'): IHTTPMiddleware {
        return {
            handle: async (request: Request, response: Response, next: NextFunction) => {
                const { name } = cookie(SESSION_COOKIE, this.environment.publicUrl, 0);
                const session = await this.sessionService.get(readCookie(request.headers.cookie, name));

                if (!session) {
                    new UnauthenticatedHTTPResponse().reply(response);
                    return;
                }

                if (permission && !(await this.accessService.permissions(session.user.id))[permission]) {
                    new ForbiddenHTTPResponse(`The permission ${permission} is required.`).reply(response);
                    return;
                }

                response.locals['session'] = session;
                next();
            },
        };
    }
}
