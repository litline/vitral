import { Limits, Quota, StorageUpdate } from '../../../package';

import { IDatabase } from '../../crosscutting/database';

/** With an amount of bytes, always */
export type IPersonLimits = Limits & { quota: number };

export interface ILimits {
    /** Of everybody together */
    limit: number;
    /** The rest are for whoever does not have its own, nor its profiles */
    defaultQuota: number;
    maxFile: number | null;
    maxLinks: number | null;
}

export interface IQuotaService {
    /** What someone can keep and what it keeps, in bytes, and the rest of its limits */
    of(userId: string): Promise<{ limit: number; used: number } & Omit<Limits, 'quota'>>;
    /** The same, with what still fits: the space of everybody can end before */
    room(userId: string): Promise<Quota>;
    /** The ones that count for someone */
    limitsOf(userId: string, database?: IDatabase, profiles?: string[]): Promise<IPersonLimits>;
    /** The profiles that someone has. Keto says them, so they are asked for before a transaction */
    profiles(userId: string): Promise<string[]>;
    /**
     * Fails when there is no space for `size` more bytes, or it is too much for one file. Until the transaction ends
     * nobody else can reserve, so two uploads can not take the same space. That is why it does not wait for Keto here
     */
    reserve(transaction: IDatabase, userId: string, size: number, profiles: string[]): Promise<void>;
    limits(): Promise<ILimits>;
    setLimits(limits: StorageUpdate): Promise<void>;
    /** Of everybody */
    used(): Promise<number>;
}
