import { Permission } from '../../../package';

import { IHTTPMiddleware } from '../../crosscutting/http-server/interfaces';

export interface IDoors {
    /** Who can enter. Leaves the session in `response.locals` */
    use: IHTTPMiddleware;
    /** Who can enter and do it */
    can(permission: Permission): IHTTPMiddleware;
}

/** For people, unless it is said */
export interface IGuard extends IDoors {
    /** Any session, even of who can not enter */
    session: IHTTPMiddleware;
    /** For people and for other applications, which come with a token of Hydra */
    withApplications: IDoors;
}
