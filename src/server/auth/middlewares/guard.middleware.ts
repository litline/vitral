import { NextFunction, Request, Response } from 'express';
import { inject, injectable } from 'inversify';

import { Permission } from '../../../package';

import { AccessTokens, IAccessService } from '../../access';
import { CommonTokens, IEnvironmentService } from '../../crosscutting/common';
import { ForbiddenHTTPResponse, UnauthenticatedHTTPResponse } from '../../crosscutting/http-server/classes/responses';
import { IHTTPMiddleware } from '../../crosscutting/http-server/interfaces';

import { AuthTokens } from '../auth.tokens';
import { SESSION_COOKIE } from '../consts/cookies.const';
import { cookie, readCookie } from '../functions/cookies.function';
import { IGuard, ISessionService } from '../interfaces';

/** Who can call a route. Express answers 500 if it can not be checked: nobody enters by mistake */
@injectable()
export class Guard implements IGuard {
    public readonly session: IHTTPMiddleware;
    public readonly use: IHTTPMiddleware;

    constructor(
        @inject(AuthTokens.ISessionService) private readonly sessionService: Pick<ISessionService, 'get'>,
        @inject(AccessTokens.IAccessService) private readonly accessService: Pick<IAccessService, 'permissions'>,
        @inject(CommonTokens.IEnvironmentService) private readonly environment: Pick<IEnvironmentService, 'publicUrl'>,
    ) {
        this.session = this.for();
        this.use = this.for('use');
    }

    public can(permission: Permission) {
        return this.for(permission);
    }

    private for(permission?: Permission): IHTTPMiddleware {
        return {
            handle: async (request: Request, response: Response, next: NextFunction) => {
                const { name } = cookie(SESSION_COOKIE, this.environment.publicUrl, 0);
                const session = await this.sessionService.get(readCookie(request.headers.cookie, name));

                if (!session) {
                    new UnauthenticatedHTTPResponse().reply(response);
                    return;
                }

                if (permission && !(await this.accessService.permissions(session.user.id)).has(permission)) {
                    new ForbiddenHTTPResponse(`The permission ${permission} is required.`).reply(response);
                    return;
                }

                response.locals['session'] = session;
                next();
            },
        };
    }
}
