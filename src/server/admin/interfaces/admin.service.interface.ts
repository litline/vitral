import { Access, Permission, Person } from '../../../package';

/** Joins what Keto says of each one with what we store */
export interface IAdminService {
    access(): Promise<Access>;
    /** Something has just been changed in Bia, by this person */
    refresh(actor: string): Promise<Access>;
    people(): Promise<Person[]>;
    permissions(userId: string): Promise<Permission[]>;
}
