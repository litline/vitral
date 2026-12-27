import {
    Share,
    ShareChanges,
    ShareCheck,
    ShareCreate,
    ShareFile,
    ShareFilesUpdate,
    ShareTarget,
    ShareUpdate,
} from '../../../package';

/** Always the ones of the user */
export interface IShareService {
    /** The newest first. With a file, only the ones that open and have it */
    list(userId: string, fileId?: string): Promise<Share[]>;
    /** What would be shared, before doing it */
    check(userId: string, target: ShareTarget): Promise<ShareCheck>;
    /** With what there is now: what arrives later is not in it */
    create(userId: string, share: ShareCreate): Promise<Share>;
    update(userId: string, id: string, changes: ShareUpdate): Promise<void>;
    /** For ever. It also leaves the list */
    close(userId: string, id: string): Promise<void>;
    files(userId: string, id: string): Promise<ShareFile[]>;
    /** How its folder has changed since it was created */
    changes(userId: string, id: string): Promise<ShareChanges>;
    updateFiles(userId: string, id: string, changes: ShareFilesUpdate): Promise<void>;
    /** Whoever administrates says if someone can share. If not, its links are closed */
    allow(userId: string, allowed: boolean): Promise<void>;
}
