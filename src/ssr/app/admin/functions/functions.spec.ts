import { covers, toLevels } from './levels.function';
import { slug } from './slug.function';

describe('Functions of the administration', () => {
    it.each([
        [' Mis Amigós ', 'mis-amigos'],
        ['¿?', 'profile'],
        ['User', 'user-3'],
        ['a'.repeat(39) + ' b', 'a'.repeat(39)],
    ])('should name %s', (title, name) => {
        expect(slug(title, ['user', 'user-2'])).toBe(name);
    });

    it('should know the level of each area', () => {
        expect(toLevels(['use', 'links:view', 'links:manage', 'claims:view', 'uploads:manage'])).toMatchObject({
            links: 'manage',
            claims: 'view',
            uploads: 'manage',
            people: 'none',
        });
        expect(toLevels(['configure'])).toMatchObject({ people: 'manage', activity: 'view' });
    });

    it('should only cover what it has', () => {
        expect(covers(['use'], { permissions: ['use', 'links:view'] })).toBe(false);
        expect(covers(['configure'], { permissions: ['use', 'links:view'] })).toBe(true);
    });
});
