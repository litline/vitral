import { Access } from '../../../package';

export interface IPermissions {
    /** Can enter */
    use: boolean;
    /** Can administrate */
    configure: boolean;
}

export interface IAccessService {
    permissions(userId: string): Promise<IPermissions>;
    /** Which roles give each permission and who has them. `names`: of the people we know */
    get(names: Map<string, string>): Promise<Access>;
}
