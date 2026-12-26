import { Folder } from '../package';

/** What the rules need to know about a folder */
export type RuleFolder = Pick<Folder, 'id' | 'parentId' | 'rule'>;
