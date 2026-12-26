import { IUser } from '../../people';

import { ITokens } from './oauth.service.interface';

export interface ICurrentSession {
    id: string;
    user: IUser;
}

export interface ISessionService {
    /** Returns what the cookie has to keep */
    create(user: IUser, tokens: ITokens): Promise<string>;
    get(token: string | undefined): Promise<ICurrentSession | undefined>;
    /** Returns the id token, to close also the session of Ory */
    delete(token: string | undefined): Promise<string | undefined>;
    /** The ones that are over */
    clean(): Promise<void>;
}
