import { MeUpdate, Person } from '../../../package';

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
    /** What each one chooses for itself */
    settings(id: string): Promise<MeUpdate>;
    setSettings(id: string, settings: MeUpdate): Promise<void>;
}
