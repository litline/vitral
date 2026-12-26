import { Tag, TagCreate, TagUpdate } from '../../../package';

/** Always the ones of the user */
export interface ITagService {
    list(userId: string): Promise<Tag[]>;
    create(userId: string, tag: TagCreate): Promise<Tag>;
    update(userId: string, id: number, changes: TagUpdate): Promise<void>;
    /** Also from its files. Not when a folder needs it */
    delete(userId: string, id: number): Promise<void>;
}
