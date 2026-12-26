import { Request, Response } from 'express';
import { inject, injectable } from 'inversify';

import { CommonTokens, IEnvironmentService, ILoggerService } from '../../crosscutting/common';
import { EHTTPMethod } from '../../crosscutting/http-server/enums/http-method.enum';
import { IHTTPController, IHTTPMiddleware, IHTTPRoute } from '../../crosscutting/http-server/interfaces';
import { IPeopleService, PeopleTokens } from '../../people';

import { AuthTokens } from '../auth.tokens';
import { LOGIN_COOKIE, SESSION_COOKIE } from '../consts/cookies.const';
import { cookie, readCookie } from '../functions/cookies.function';
import { safePath } from '../functions/safe-path.function';
import { ILogin, IOAuthService, ISessionService } from '../interfaces';
import { SESSION_DAYS } from '../services/session.service';

/** Ways in and out. The browser visits them: they answer with redirections */
@injectable()
export class AuthController implements IHTTPController {
    public readonly path = '/auth';
    public readonly routes: IHTTPRoute[];

    private readonly loginCookie;
    private readonly sessionCookie;

    constructor(
        @inject(AuthTokens.IOAuthService) private readonly oauthService: IOAuthService,
        @inject(AuthTokens.ISessionService) private readonly sessionService: ISessionService,
        @inject(PeopleTokens.IPeopleService) private readonly peopleService: Pick<IPeopleService, 'save'>,
        @inject(CommonTokens.IEnvironmentService) private readonly environment: Pick<IEnvironmentService, 'publicUrl'>,
        @inject(CommonTokens.IValidateOrigin) validateOrigin: IHTTPMiddleware,
        @inject(CommonTokens.ILoggerService) private readonly loggerService: ILoggerService,
    ) {
        this.loginCookie = cookie(LOGIN_COOKIE, environment.publicUrl, 10 * 60_000);
        this.sessionCookie = cookie(SESSION_COOKIE, environment.publicUrl, SESSION_DAYS * 24 * 60 * 60_000);
        this.routes = [
            { method: EHTTPMethod.GET, path: '/login', action: this.login.bind(this) },
            { method: EHTTPMethod.GET, path: '/callback', action: this.callback.bind(this) },
            {
                // Not a link: another site could close the session of anybody with an image
                method: EHTTPMethod.POST,
                path: '/logout',
                action: this.logout.bind(this),
                middlewares: { before: [validateOrigin] },
            },
        ];
    }

    public async login({ query }: Request, response: Response) {
        const { url, login } = await this.oauthService.login();
        const { name, options } = this.loginCookie;

        response.cookie(name, JSON.stringify({ ...login, back: safePath(query['back']) }), options);
        response.redirect(303, url);
    }

    public async callback({ headers, originalUrl }: Request, response: Response) {
        const { name, options } = this.loginCookie;
        const kept = readCookie(headers.cookie, name);

        response.clearCookie(name, { ...options, maxAge: undefined });

        try {
            const { back, ...login } = JSON.parse(kept!) as ILogin & { back: string };
            const { user, tokens } = await this.oauthService.callback(
                new URL(originalUrl, this.environment.publicUrl),
                login,
            );

            await this.peopleService.save(user);
            response.cookie(
                this.sessionCookie.name,
                await this.sessionService.create(user, tokens),
                this.sessionCookie.options,
            );
            response.redirect(303, safePath(back));
        } catch (error) {
            // Cancelled, too slow, or an old link. The screen offers to try again
            this.loggerService.warn('Login failed', { error });
            response.redirect(303, '/?login=failed');
        }
    }

    public async logout({ headers }: Request, response: Response) {
        const { name, options } = this.sessionCookie;
        const idToken = await this.sessionService.delete(readCookie(headers.cookie, name));

        response.clearCookie(name, { ...options, maxAge: undefined });
        response.redirect(303, await this.oauthService.logout(idToken));
    }
}
