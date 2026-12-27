import { getFolder } from '@mocks/library.mock';

import { hashKey, newKey, passSecret, seal, unseal } from './keys.function';
import { checkPassword, hashPassword } from './password.function';
import { placeIn } from './place-in.function';

describe('keys', () => {
    it('should give another one each time', () => {
        expect(newKey()).toMatch(/^[\w-]{32}$/);
        expect(newKey()).not.toBe(newKey());
        expect(hashKey('a')).toHaveLength(64);
    });

    it('should cipher with the secret of the server, and not say anything with another one', () => {
        const sealed = seal('the key', 'secret');

        expect(sealed).not.toBe(seal('the key', 'secret'));
        expect(unseal(sealed, 'secret')).toBe('the key');
        expect(unseal(sealed, 'other')).toBeUndefined();
        expect(unseal('', 'secret')).toBeUndefined();
    });

    it('should not sign the passes with the secret of the permissions to move files', () => {
        expect(passSecret('secret')).not.toBe('secret');
        expect(passSecret('secret')).toBe(passSecret('secret'));
    });
});

describe('passwords', () => {
    it('should know which one it is, however it is written', async () => {
        const hash = await hashPassword('ma\u00f1ana');

        expect(hash).not.toBe(await hashPassword('ma\u00f1ana'));
        await expect(checkPassword('man\u0303ana', hash)).resolves.toBe(true);
        await expect(checkPassword('manana', hash)).resolves.toBe(false);
    });
});

describe('placeIn', () => {
    const folders = [
        getFolder('music', 'Música', [[{ tag: 1 }]]),
        getFolder('ariete', 'Ariete', [[{ tag: 2 }]], { parentId: 'music' }),
        getFolder('live', 'Directos', [[{ tag: 3 }]], { parentId: 'ariete' }),
        getFolder('best', 'Las mejores', [[{ tag: 4 }]], { parentId: 'ariete' }),
        getFolder('other', 'Otra', [[{ tag: 3 }]]),
    ];

    it('should put each file once, in the deepest folder', () => {
        const place = placeIn('ariete', folders);

        expect(place([1, 2])).toStrictEqual([]);
        expect(place([1, 2, 3])).toStrictEqual(['Directos']);
        expect(place([1, 2, 3, 4])).toStrictEqual(['Directos']);
        expect(place([1, 2, 3, 4])).toStrictEqual(['Directos']);
        expect(placeIn('music', folders)([1, 2, 4])).toStrictEqual(['Ariete', 'Las mejores']);
    });
});
