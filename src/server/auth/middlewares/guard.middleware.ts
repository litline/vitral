import { NextFunction, Request, Response } from 'express';
import { inject, injectable } from 'inversify';

import { Permission } from '../../../package';
import { visitorOf } from '../../../transfer/protocol/link.type';

import { AccessTokens, IAccessService } from '../../access';
import { applicationSubject } from '../../access/functions/application-subject.function';
import { CommonTokens, IEnvironmentService } from '../../crosscutting/common';
import { HTTPError } from '../../crosscutting/common/errors/http-error';
import { ForbiddenHTTPResponse, UnauthenticatedHTTPResponse } from '../../crosscutting/http-server/classes/responses';
import { IHTTPMiddleware } from '../../crosscutting/http-server/interfaces';

import { AuthTokens } from '../auth.tokens';
import { SESSION_COOKIE } from '../consts/cookies.const';
import { readBearer } from '../functions/bearer.function';
import { cookie, readCookie } from '../functions/cookies.function';
import { IApplicationService, ICurrentSession, IDoors, IGuard, ISessionService } from '../interfaces';

/** For whom an application asks for a permission to transfer. It is only a name: nobody here knows who it is */
const PERSON = /^[A-Za-z0-9_-]{1,64}$/;

/** Who can call a route. Express answers 500 if it can not be checked: nobody enters by mistake */
@injectable()
export class Guard implements IGuard {
    public readonly session: IHTTPMiddleware;
    public readonly use: IHTTPMiddleware;
    public readonly withApplications: IDoors;

    constructor(
        @inject(AuthTokens.ISessionService) private readonly sessionService: Pick<ISessionService, 'get'>,
        @inject(AuthTokens.IApplicationService) private readonly applicationService: IApplicationService,
        @inject(AccessTokens.IAccessService) private readonly accessService: Pick<IAccessService, 'permissions'>,
        @inject(CommonTokens.IEnvironmentService) private readonly environment: Pick<IEnvironmentService, 'publicUrl'>,
    ) {
        this.session = this.for();
        this.use = this.for('use');
        this.withApplications = {
            use: this.for('use', true),
            can: (permission) => this.for(permission, true),
        };
    }

    public can(permission: Permission) {
        return this.for(permission);
    }

    private for(permission?: Permission, applications = false): IHTTPMiddleware {
        return {
            handle: async (request: Request, response: Response, next: NextFunction) => {
                const token = readBearer(request.headers);

                // With a token the cookie is never looked at: they are two different doors
                if (token !== undefined && !applications) {
                    new ForbiddenHTTPResponse('This is only for people.').reply(response);
                    return;
                }

                const clientId = token === undefined ? undefined : await this.applicationService.identify(token);
                const session = token === undefined ? await this.person(request) : undefined;
                const subject = clientId === undefined ? session?.user.id : applicationSubject(clientId);

                if (subject === undefined) {
                    new UnauthenticatedHTTPResponse().reply(response);
                    return;
                }

                if (permission && !(await this.accessService.permissions(subject)).has(permission)) {
                    new ForbiddenHTTPResponse(`The permission ${permission} is required.`).reply(response);
                    return;
                }

                response.locals['session'] = session ?? (await this.application(clientId!, request));
                next();
            },
        };
    }

    private person({ headers }: Request) {
        const { name } = cookie(SESSION_COOKIE, this.environment.publicUrl, 0);

        return this.sessionService.get(readCookie(headers.cookie, name));
    }

    private async application(clientId: string, { headers }: Request): Promise<ICurrentSession> {
        const person = headers['on-behalf-of'];

        if (person !== undefined && !(typeof person === 'string' && PERSON.test(person))) {
            throw new HTTPError(400, 'BAD_REQUEST', '"On-Behalf-Of" can only have letters, numbers, "-" and "_"');
        }

        return {
            id: clientId,
            user: await this.applicationService.owner(clientId),
            actor: visitorOf(clientId, person),
        };
    }
}
