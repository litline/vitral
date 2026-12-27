import { IUser } from '../../people';

/** Other applications that keep their files here: clients of Hydra, that enter with a token and without anybody */
export interface IApplicationService {
    /** Which client has this token. Nothing when it is not of any, it is old, or it is not for Vitral */
    identify(token: string): Promise<string | undefined>;
    /** The owner of its files, which is created the first time. Only for who can enter */
    owner(clientId: string): Promise<IUser>;
}
