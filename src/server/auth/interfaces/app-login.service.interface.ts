import { IUser } from '../../people';

import { ITokens } from './oauth.service.interface';

/** Who asks for a login from the app: where it listens in its own device, and the SHA-256 of a secret that it keeps */
export interface IAppLogin {
    port: number;
    challenge: string;
}

export interface IEntered {
    user: IUser;
    tokens: ITokens;
}

export interface IAppLoginService {
    /** `undefined` when it does not come from the app. It fails when what comes is wrong */
    read(query: Record<string, unknown>): IAppLogin | undefined;
    /** Keeps who has entered for a moment. Returns where the browser finds the app, with what it has to give it */
    enter(login: IAppLogin, entered: IEntered): string;
    /** Only one time, and only for who has the secret */
    take(code: unknown, verifier: unknown): IEntered | undefined;
}
