import { IUser } from '../../people';

/** What has to be the same when the user comes back from Ory */
export interface ILogin {
    state: string;
    nonce: string;
    verifier: string;
}

export interface ITokens {
    idToken?: string;
    refreshToken?: string;
}

export interface IOAuthService {
    /** Where to send the browser to log in */
    login(): Promise<{ url: string; login: ILogin }>;
    /** Who it is. `url` is the one the browser came back with */
    callback(url: URL, login: ILogin): Promise<{ user: IUser; tokens: ITokens }>;
    /** New tokens. `undefined` when Ory says that the session has finished */
    refresh(refreshToken: string): Promise<ITokens | undefined>;
    /** Whether Hydra knows that client, and lets it use the scope */
    allows(clientId: string, clientSecret: string, scope: string): Promise<boolean>;
    /** Where to send the browser to close also the session of Ory */
    logout(idToken?: string): Promise<string>;
}
