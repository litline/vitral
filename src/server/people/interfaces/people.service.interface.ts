import { Limits, MeUpdate, Person } from '../../../package';

export interface IUser {
    /** Identity of Ory */
    id: string;
    name: string;
    email?: string;
}

/** What we store of someone: its profiles are in Keto */
export type IPerson = Omit<Person, 'limits' | 'profiles'>;

export interface IPeopleService {
    /** Someone has just entered */
    save(user: IUser): Promise<void>;
    list(): Promise<IPerson[]>;
    names(): Promise<Map<string, string>>;
    /** Only its own ones. `null`: what its profiles say, or what everybody has */
    setLimits(id: string, limits: Limits): Promise<void>;
    /** What each one chooses for itself */
    settings(id: string): Promise<MeUpdate>;
    setSettings(id: string, settings: MeUpdate): Promise<void>;
}
