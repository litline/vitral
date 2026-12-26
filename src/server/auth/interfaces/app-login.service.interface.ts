import { IUser } from '../../people';

import { ITokens } from './oauth.service.interface';

/** Who asks for a login from the app: how to find it in its device, and the SHA-256 of a secret that it keeps */
export interface IAppLogin {
    /** The port where it listens or, in a phone, `android` */
    app: number | 'android';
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
