import { MeUpdate, Person } from '../../../package';

export interface IUser {
    /** Identity of Ory */
    id: string;
    name: string;
    email?: string;
}

/** What each one chooses for itself, and whether whoever administrates lets it create links */
export interface IPersonSettings extends MeUpdate {
    canShare: boolean;
}

export interface IPeopleService {
    /** Someone has just entered */
    save(user: IUser): Promise<void>;
    list(): Promise<Person[]>;
    names(): Promise<Map<string, string>>;
    /** `null`: the default one */
    setQuota(id: string, quota: number | null): Promise<void>;
    settings(id: string): Promise<IPersonSettings>;
    setSettings(id: string, settings: MeUpdate): Promise<void>;
}
