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
    /** How it calls itself, and where its public keys are */
    issuer(): Promise<{ issuer: string; keysUrl: string }>;
    /** Where to send the browser to log in */
    login(): Promise<{ url: string; login: ILogin }>;
    /** Who it is. `url` is the one the browser came back with */
    callback(url: URL, login: ILogin): Promise<{ user: IUser; tokens: ITokens }>;
    /** New tokens. `undefined` when Ory says that the session has finished */
    refresh(refreshToken: string): Promise<ITokens | undefined>;
    /** Where to send the browser to close also the session of Ory */
    logout(idToken?: string): Promise<string>;
}
