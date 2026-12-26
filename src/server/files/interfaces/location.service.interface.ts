export interface ILocationService {
    /** Takes out of a file where it was made, for ever */
    remove(userId: string, id: string): Promise<void>;
}
