import { IAccessState } from '../../access';

export interface IAccessHistoryService {
    /**
     * Writes what has changed in Keto since the last time. The changes are made in Bia, so this is how we know about
     * them: `actor` says that it has just done them, and without it nobody knows who did
     */
    see(state: IAccessState, actor?: string): Promise<void>;
}
