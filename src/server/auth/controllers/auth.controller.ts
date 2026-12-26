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
import { IAppLogin, IAppLoginService, IEntered, ILogin, IOAuthService, ISessionService } from '../interfaces';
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
        @inject(AuthTokens.IAppLoginService) private readonly appLoginService: IAppLoginService,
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
            {
                method: EHTTPMethod.POST,
                path: '/app',
                action: this.app.bind(this),
                middlewares: { before: [validateOrigin] },
            },
        ];
    }

    public async login({ query }: Request, response: Response) {
        let app: IAppLogin | undefined;

        try {
            app = this.appLoginService.read(query);
        } catch {
            response.redirect(303, '/?login=failed');
            return;
        }

        const { url, login } = await this.oauthService.login();
        const { name, options } = this.loginCookie;

        response.cookie(name, JSON.stringify({ ...login, back: safePath(query['back']), app }), options);
        response.redirect(303, url);
    }

    public async callback({ headers, originalUrl }: Request, response: Response) {
        const { name, options } = this.loginCookie;
        const kept = readCookie(headers.cookie, name);

        response.clearCookie(name, { ...options, maxAge: undefined });

        try {
            const { back, app, ...login } = JSON.parse(kept!) as ILogin & { back: string; app?: IAppLogin };
            const entered = await this.oauthService.callback(
                new URL(originalUrl, this.environment.publicUrl),
                login,
            );

            await this.peopleService.save(entered.user);

            // The session is for the app, not for this browser
            if (app) {
                response.redirect(303, this.appLoginService.enter(app, entered));
                return;
            }

            await this.open(response, entered);
            response.redirect(303, safePath(back));
        } catch (error) {
            // Cancelled, too slow, or an old link. The screen offers to try again
            this.loggerService.warn('Login failed', { error });
            response.redirect(303, '/?login=failed');
        }
    }

    /** The app comes with what the browser gave it */
    public async app({ body }: Request, response: Response) {
        const entered = this.appLoginService.take(body?.code, body?.verifier);

        if (!entered) {
            response.sendStatus(403);
            return;
        }

        await this.open(response, entered);
        response.sendStatus(204);
    }

    public async logout({ headers, query }: Request, response: Response) {
        const { name, options } = this.sessionCookie;
        const idToken = await this.sessionService.delete(readCookie(headers.cookie, name));

        response.clearCookie(name, { ...options, maxAge: undefined });
        // The session of Ory is the one of the browser: closing the app does not touch it
        response.redirect(303, query['app'] ? '/' : await this.oauthService.logout(idToken));
    }

    private async open(response: Response, { user, tokens }: IEntered) {
        const { name, options } = this.sessionCookie;

        response.cookie(name, await this.sessionService.create(user, tokens), options);
    }
}
