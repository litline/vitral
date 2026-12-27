import { Permission } from '../../../package';

import { IHTTPMiddleware } from '../../crosscutting/http-server/interfaces';

export interface IGuard {
    /** Any session, even of who can not enter */
    session: IHTTPMiddleware;
    /** Who can enter. Leaves the session in `response.locals` */
    use: IHTTPMiddleware;
    /** Who can enter and do it */
    can(permission: Permission): IHTTPMiddleware;
}
