import { ShareFile } from '@package';

import { byFolder, firstOf } from './by-folder.function';

const file = (name: string, ...path: string[]): ShareFile => ({ id: name, name, path, size: 1, type: '' });
const look = (folders: ReturnType<typeof byFolder>) =>
    folders.map(({ path, files }) => `${path.join('/')}: ${files.map(({ name }) => name).join()}`);

describe('byFolder', () => {
    const folders = byFolder(
        [
            file('b', 'Zeta'),
            file('10'),
            file('a', 'Álbum', 'Directos'),
            file('2'),
            file('c', 'Álbum'),
            file('É', 'Zeta'),
        ],
        'es',
    );

    it('should put the loose ones first, and each folder after the one that has it', () => {
        expect(look(folders)).toStrictEqual([': 2,10', 'Álbum: c', 'Álbum/Directos: a', 'Zeta: b,É']);
    });

    it('should give only the first ones', () => {
        expect(look(firstOf(folders, 3))).toStrictEqual([': 2,10', 'Álbum: c']);
    });
});
