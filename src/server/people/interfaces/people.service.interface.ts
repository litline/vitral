import { Person } from '../../../package';

export interface IUser {
    /** Identity of Ory */
    id: string;
    name: string;
    email?: string;
}

export interface IPeopleService {
    /** Someone has just entered */
    save(user: IUser): Promise<void>;
    list(): Promise<Person[]>;
    names(): Promise<Map<string, string>>;
    /** `null`: the default one */
    setQuota(id: string, quota: number | null): Promise<void>;
}
