import { Limits, ProfileUpdate } from '../../../package';

/** Of each profile, what Keto can not store. A profile without anything here is fine */
export interface IProfileService {
    all(): Promise<Map<string, { title?: string; limits: Limits }>>;
    save(name: string, update: ProfileUpdate): Promise<void>;
    delete(name: string): Promise<void>;
}
