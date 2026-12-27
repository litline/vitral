import { folderFinder } from './folder-finder.function';
import { RuleFolder } from './rule-folder.type';

/**
 * In which folders a file with these tags is. The browser knows with it what a change of tags will do before saving it.
 * For many files, `folderFinder`
 */
export const foldersOf = (tagIds: number[], folders: RuleFolder[]): Set<string> => folderFinder(folders)(tagIds);
