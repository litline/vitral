import { StorageUpdate } from '../../../package';

import { IDatabase } from '../../crosscutting/database';

export interface ILimits {
    /** Of everybody together */
    limit: number;
    defaultQuota: number;
}

export interface IQuotaService {
    /** What someone can keep and what it keeps, in bytes */
    of(userId: string): Promise<{ limit: number; used: number }>;
    /**
     * Fails when there is no space for `size` more bytes. Until the transaction ends nobody else can reserve, so two
     * uploads can not take the same space
     */
    reserve(transaction: IDatabase, userId: string, size: number): Promise<void>;
    limits(): Promise<ILimits>;
    setLimits(limits: StorageUpdate): Promise<void>;
    /** Of everybody */
    used(): Promise<number>;
}
