import { folderTree } from './folder-tree.function';
import { planFolders } from './plan-folders.function';

describe('folderTree', () => {
    it('should put after each folder what it has inside', () => {
        const rows = folderTree(planFolders(['M/B/1', 'M/A/1', 'M/A/2', 'M/B'], () => true));

        expect(rows.map(({ name, depth }) => `${depth}${name}`)).toStrictEqual(['0M', '1A', '21', '22', '1B', '21']);
        expect(new Set(rows.map(({ id }) => id)).size).toBe(6);
    });
});
