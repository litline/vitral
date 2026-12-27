import * as oauth from 'openid-client';

import { OAuthService } from './oauth.service';

vi.mock('openid-client', async (original) => ({
    ...(await original<typeof oauth>()),
    discovery: vi.fn(),
    authorizationCodeGrant: vi.fn(),
    refreshTokenGrant: vi.fn(),
    clientCredentialsGrant: vi.fn(),
}));

describe('OAuthService', () => {
    const environment = {
        oauthIssuerUrl: 'http://localhost:4444/',
        oauthClientId: 'vitral',
        oauthClientSecret: 'secret',
        publicUrl: 'https://vitral.example',
    };
    let service: OAuthService;

    beforeEach(() => {
        const configuration = new oauth.Configuration(
            {
                issuer: 'http://ory',
                authorization_endpoint: 'http://ory/oauth2/auth',
                end_session_endpoint: 'http://ory/logout',
            },
            'vitral',
        );
        oauth.allowInsecureRequests(configuration);
        vi.mocked(oauth.discovery).mockResolvedValue(configuration);
        service = new OAuthService(environment);
    });

    it('should send the browser to Ory with everything that has to come back', async () => {
        const { url, login } = await service.login();
        const { origin, searchParams } = new URL(url);

        expect(origin).toBe('http://ory');
        expect(Object.fromEntries(searchParams)).toMatchObject({
            client_id: 'vitral',
            redirect_uri: 'https://vitral.example/auth/callback',
            response_type: 'code',
            scope: 'openid offline_access email profile',
            state: login.state,
            nonce: login.nonce,
            code_challenge: await oauth.calculatePKCECodeChallenge(login.verifier),
            code_challenge_method: 'S256',
        });
    });

    it('should know who came back', async () => {
        vi.mocked(oauth.authorizationCodeGrant).mockResolvedValue({
            id_token: 'id',
            refresh_token: 'refresh',
            claims: () => ({ sub: 'ada', name: 'Ada' }),
        } as never);
        const url = new URL('https://vitral.example/auth/callback?code=1');

        await expect(service.callback(url, { state: 's', nonce: 'n', verifier: 'v' })).resolves.toStrictEqual({
            user: { id: 'ada', name: 'Ada', email: undefined },
            tokens: { idToken: 'id', refreshToken: 'refresh' },
        });
        expect(oauth.authorizationCodeGrant).toHaveBeenCalledWith(expect.anything(), url, {
            expectedState: 's',
            expectedNonce: 'n',
            pkceCodeVerifier: 'v',
            idTokenExpected: true,
        });
    });

    it('should know what a client can do, and tell a refusal from a problem', async () => {
        const grant = vi.mocked(oauth.clientCredentialsGrant);
        const refused = (status: number) =>
            new oauth.ResponseBodyError('refused', {
                cause: { error: 'invalid_scope' },
                response: new Response(null, { status }),
            } as never);

        grant.mockResolvedValueOnce({ access_token: 'token', scope: 'vitral.publish' } as never);
        await expect(service.allows('ci', 'secret', 'vitral.publish')).resolves.toBe(true);
        expect(grant.mock.lastCall![0].clientMetadata().client_id).toBe('ci');
        expect(grant.mock.lastCall![1]).toStrictEqual({ scope: 'vitral.publish' });

        grant.mockResolvedValueOnce({ access_token: 'token', scope: 'registry' } as never);
        await expect(service.allows('ci', 'secret', 'vitral.publish')).resolves.toBe(false);

        grant.mockRejectedValueOnce(refused(400));
        await expect(service.allows('ci', 'other', 'vitral.publish')).resolves.toBe(false);

        grant.mockRejectedValueOnce(refused(500));
        await expect(service.allows('ci', 'secret', 'vitral.publish')).rejects.toThrow('refused');
    });

    it('should tell a session that is over from a problem', async () => {
        const refused = (error: string) =>
            new oauth.ResponseBodyError('refused', { cause: { error }, response: new Response(null) } as never);

        vi.mocked(oauth.refreshTokenGrant).mockResolvedValueOnce({ refresh_token: 'new' } as never);
        await expect(service.refresh('old')).resolves.toStrictEqual({ idToken: undefined, refreshToken: 'new' });

        vi.mocked(oauth.refreshTokenGrant).mockRejectedValueOnce(refused('invalid_grant'));
        await expect(service.refresh('old')).resolves.toBeUndefined();

        vi.mocked(oauth.refreshTokenGrant).mockRejectedValueOnce(refused('invalid_client'));
        await expect(service.refresh('old')).rejects.toThrow();
    });

    it('should close also the session of Ory, if we know which one', async () => {
        const url = new URL(await service.logout('id'));

        expect(url.pathname).toBe('/logout');
        expect(url.searchParams.get('id_token_hint')).toBe('id');
        expect(url.searchParams.get('post_logout_redirect_uri')).toBe('https://vitral.example/');
        await expect(service.logout()).resolves.toBe('https://vitral.example/');
    });

    it('should ask for its addresses again if Ory was not there', async () => {
        vi.mocked(oauth.discovery).mockRejectedValueOnce(new Error('down'));

        await expect(service.login()).rejects.toThrow('down');
        await expect(service.login()).resolves.toBeDefined();
        await service.login();
        expect(oauth.discovery).toHaveBeenCalledTimes(2);
    });
});
