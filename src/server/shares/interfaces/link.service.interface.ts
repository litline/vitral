import { AdminLink } from '../../../package';

/** Links of everybody, for whoever administrates. It never says how to open one */
export interface ILinkService {
    /** The ones that nobody has closed, the newest first */
    list(): Promise<AdminLink[]>;
    /** For ever. Its owner still sees it, with the reason. Returns whose it was */
    close(id: string, reason?: string): Promise<{ owner: string; title: string }>;
    /** Returns how many */
    closeOf(userId: string, reason?: string): Promise<number>;
}
