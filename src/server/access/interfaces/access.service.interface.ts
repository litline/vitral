import { Permission, Profile } from '../../../package';

/** Who has what, as it is in Keto */
export interface IAccessState {
    application: string;
    profiles: Pick<Profile, 'members' | 'name' | 'permissions'>[];
    /** What is given to somebody without a profile */
    others: { subject: string; permissions: Permission[] }[];
}

export interface IAccessService {
    /** Everything someone can do: nothing without `use`, and all of it with `configure` */
    permissions(userId: string): Promise<ReadonlySet<Permission>>;
    /** Names of the profiles that someone has directly */
    profiles(userId: string): Promise<string[]>;
    state(): Promise<IAccessState>;
    /** Something has changed: what is remembered is of no use */
    forget(): void;
}
