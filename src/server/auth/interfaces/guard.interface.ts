import { IHTTPMiddleware } from '../../crosscutting/http-server/interfaces';

export interface IGuard {
    /** Any session, even of who can not enter */
    session: IHTTPMiddleware;
    /** Who can enter. Leaves the session in `response.locals` */
    use: IHTTPMiddleware;
    /** Who can administrate */
    configure: IHTTPMiddleware;
    /** A machine, not a person: the pipeline, with its client of Hydra. It can publish the installers of the app */
    publish: IHTTPMiddleware;
}
