/** Files that are in no other place. They keep their tags, so they can go back */
export interface ITrashService {
    add(userId: string, ids: string[]): Promise<void>;
    restore(userId: string, ids: string[]): Promise<void>;
    /** For ever, like the ones below */
    delete(userId: string, id: string): Promise<void>;
    empty(userId: string): Promise<void>;
    /** What everybody left there too long ago */
    expire(): Promise<void>;
}
