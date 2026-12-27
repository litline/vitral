import { inject, injectable } from 'inversify';
import * as oauth from 'openid-client';

import { CommonTokens, IEnvironmentService } from '../../crosscutting/common';

import { toUser } from '../functions/to-user.function';
import { ILogin, IOAuthService, ITokens } from '../interfaces';

/** `offline_access` gives the refresh token, which is how we know that the session of Ory is still there */
const SCOPE = 'openid offline_access email profile';

/** Hydra, with the screens of Bia. Authorization code with PKCE */
@injectable()
export class OAuthService implements IOAuthService {
    private configuration?: Promise<oauth.Configuration>;

    constructor(
        @inject(CommonTokens.IEnvironmentService)
        private readonly environment: Pick<
            IEnvironmentService,
            'oauthClientId' | 'oauthClientSecret' | 'oauthIssuerUrl' | 'publicUrl'
        >,
    ) {}

    public async login() {
        const configuration = await this.discover();
        const login = {
            state: oauth.randomState(),
            nonce: oauth.randomNonce(),
            verifier: oauth.randomPKCECodeVerifier(),
        };
        const url = oauth.buildAuthorizationUrl(configuration, {
            redirect_uri: this.url('/auth/callback'),
            scope: SCOPE,
            state: login.state,
            nonce: login.nonce,
            code_challenge: await oauth.calculatePKCECodeChallenge(login.verifier),
            code_challenge_method: 'S256',
        });

        return { url: url.href, login };
    }

    public async callback(url: URL, { state, nonce, verifier }: ILogin) {
        const tokens = await oauth.authorizationCodeGrant(await this.discover(), url, {
            expectedState: state,
            expectedNonce: nonce,
            pkceCodeVerifier: verifier,
            idTokenExpected: true,
        });

        return { user: toUser(tokens.claims()!), tokens: this.toTokens(tokens) };
    }

    public async refresh(refreshToken: string) {
        try {
            return this.toTokens(await oauth.refreshTokenGrant(await this.discover(), refreshToken));
        } catch (error) {
            // Closed in Ory, or the account does not exist anymore. Anything else is a problem of ours
            if (error instanceof oauth.ResponseBodyError && error.error === 'invalid_grant') {
                return undefined;
            }

            throw error;
        }
    }

    public async allows(clientId: string, clientSecret: string, scope: string) {
        const client = new oauth.Configuration(
            (await this.discover()).serverMetadata(),
            clientId,
            undefined,
            oauth.ClientSecretBasic(clientSecret),
        );

        if (this.local) {
            oauth.allowInsecureRequests(client);
        }

        try {
            const granted = await oauth.clientCredentialsGrant(client, { scope });

            return (granted.scope ?? scope).split(' ').includes(scope);
        } catch (error) {
            // It does not exist, the secret is another one, or the scope is not for it. Anything else is a problem of ours
            if (error instanceof oauth.ResponseBodyError || error instanceof oauth.WWWAuthenticateChallengeError) {
                if (error.status < 500) {
                    return false;
                }
            }

            throw error;
        }
    }

    public async logout(idToken?: string) {
        const back = this.url('/');

        // Without the token Ory does not know whose session it is, and it would ask
        return idToken
            ? oauth.buildEndSessionUrl(await this.discover(), { id_token_hint: idToken, post_logout_redirect_uri: back })
                  .href
            : back;
    }

    private url(path: string) {
        return new URL(path, this.environment.publicUrl).href;
    }

    private toTokens({ id_token, refresh_token }: oauth.TokenEndpointResponse): ITokens {
        return { idToken: id_token, refreshToken: refresh_token };
    }

    /** The one of this machine, to develop */
    private get local() {
        return new URL(this.environment.oauthIssuerUrl).hostname === 'localhost';
    }

    /** Asked once. If it fails, the next one tries again */
    private discover() {
        const { oauthClientId, oauthClientSecret, oauthIssuerUrl } = this.environment;

        this.configuration ??= oauth
            .discovery(new URL(oauthIssuerUrl), oauthClientId, undefined, oauth.ClientSecretBasic(oauthClientSecret), {
                execute: this.local ? [oauth.allowInsecureRequests] : [],
            })
            .catch((error) => {
                this.configuration = undefined;
                throw error;
            });

        return this.configuration;
    }
}
