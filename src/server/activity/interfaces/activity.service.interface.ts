import { Activity, ActivityPage } from '../../../package';

import { IDatabase } from '../../crosscutting/database';

export interface INote {
    action: Activity['action'];
    /** Who did it. Without it, nobody knows */
    actor?: string;
    /** Person it was done to */
    target?: string;
    details?: Record<string, unknown>;
}

/** What is changed in the administration. It is also written in the logs, for whoever keeps them */
export interface IActivityService {
    note(note: INote, database?: IDatabase): Promise<void>;
    /** The newest first */
    list(before?: number): Promise<ActivityPage>;
    /** Forgets what is old */
    clean(): Promise<void>;
}
