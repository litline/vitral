import { LlHue, llHueOf } from '@litline/design/core';

import { getFolder } from '@mocks/library.mock';

import { tagHues } from './tag-hues.function';

const tagsOf = (...names: (string | [string, LlHue])[]) =>
    names.map((one, index) => ({
        id: index + 1,
        ...(typeof one === 'string' ? { name: one } : { name: one[0], hue: one[1] }),
    }));

describe('tagHues', () => {
    it('should give the same color to everything that is inside of a main folder', () => {
        const folders = [
            getFolder('disc', 'Disc', [[{ tag: 3 }]], { parentId: 'artist' }),
            getFolder('music', 'Music', [[{ tag: 1 }]]),
            getFolder('artist', 'Artist', [[{ tag: 2 }]], { parentId: 'music' }),
        ];
        const hues = tagHues(tagsOf('Music', 'Artist', 'Disc', 'nowhere'), folders);

        expect([...hues.values()]).toStrictEqual([llHueOf('Music'), llHueOf('Music'), llHueOf('Music'), 'gray']);
    });

    it('should respect what was chosen, and extend it to what is inside', () => {
        const folders = [
            getFolder('music', 'Music', [[{ tag: 1 }]]),
            getFolder('artist', 'Artist', [[{ tag: 2 }]], { parentId: 'music' }),
            getFolder('other', 'Other', [[{ tag: 3 }]], { parentId: 'music' }),
        ];

        expect([...tagHues(tagsOf(['Music', 'pink'], 'Artist', ['Other', 'red']), folders).values()]).toStrictEqual([
            'pink',
            'pink',
            'red',
        ]);
    });

    it('should not repeat a color in the main folders until there are no more, nor change it with a new one', () => {
        const names = Array.from({ length: 8 }, (_, index) => `Folder ${index}`);
        const folders = names.map((name, index) => getFolder(name, name, [[{ tag: index + 1 }]]));
        const all = [...tagHues(tagsOf(...names), folders).values()];

        expect(new Set(all.slice(0, 6)).size).toBe(6);
        expect(all).not.toContain('gray');
        // The last one arrives the first in the list
        expect([...tagHues(tagsOf(...names.slice(0, 7)), folders.slice(0, 7).reverse()).values()]).toStrictEqual(
            all.slice(0, 7),
        );
    });

    it('should follow a rule that names another folder, or nothing', () => {
        const folders = [
            getFolder('music', 'Music', [[{ tag: 1 }]]),
            getFolder('same', 'Same', [[{ folder: 'music' }]]),
            getFolder('inside', 'Inside', [[{ tag: 2 }]], { parentId: 'same' }),
            getFolder('all', 'All', []),
            getFolder('lost', 'Lost', [[{ tag: 3 }, { tag: 99 }]], { parentId: 'all' }),
        ];

        expect([...tagHues(tagsOf(['Music', 'red'], 'Inside', 'Lost'), folders).values()]).toStrictEqual([
            'red',
            'red',
            'gray',
        ]);
    });
});
