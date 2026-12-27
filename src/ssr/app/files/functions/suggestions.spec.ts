import { planFolders } from './plan-folders.function';
import { suggestTags, toTagName } from './suggest-tags.function';

const KINDS = { photo: 'foto', video: 'vídeo', music: 'música', document: 'documento' };
const file = (name: string, path = '', takenAt?: string) => ({ name, path, type: '', metadata: { takenAt } });

describe('suggestTags', () => {
    it('should offer the type, the folders and the year', () => {
        const { names, of } = suggestTags(
            [file('a.jpg', 'Fotos/Roma', '2024-05-01T10:00:00'), file('b.zip', 'fotos'), file('c.mp3')],
            KINDS,
        );

        expect(of).toStrictEqual([['foto', 'fotos', 'roma', '2024'], ['fotos'], ['música']]);
        expect(names.get('fotos')).toBe('Fotos');
    });

    it('should not offer twice the same, as with a folder that is called like its type', () => {
        expect(suggestTags([file('a.jpg', 'Foto/2024/Foto', '2024-05-01T10:00:00')], KINDS).of).toStrictEqual([
            ['foto', '2024'],
        ]);
    });

    it('should leave out the deepest folders when there are too many', () => {
        const files = Array.from({ length: 600 }, (_, index) => file('a.zip', `Discos/${index}/CD${index}`));
        const { names, ignored } = suggestTags(files, KINDS);

        expect(names.size).toBe(1000);
        expect([...names.keys()].slice(0, 3)).toStrictEqual(['discos', '0', '1']);
        expect(ignored).toBe(201);
    });

    it('should not leave out any disc of a collection of music', () => {
        const files = Array.from({ length: 210 }, (_, index) =>
            file('a.mp3', `Musica/Grupo ${index % 50}/Disco ${index}`),
        );
        const { names, of, ignored } = suggestTags(files, KINDS);
        const folders = planFolders(
            files.map(({ path }) => path),
            (key) => names.has(key),
        );

        expect(ignored).toBe(0);
        expect(of[209]).toStrictEqual(['música', 'musica', 'grupo 9', 'disco 209']);
        expect(folders).toHaveLength(261);
        expect(folders[folders.find(({ name }) => name === 'Disco 209')!.parent!].name).toBe('Grupo 9');
    });

    it('should put them as people count', () => {
        const files = ['10', '2', '1'].map((number) => file('a.zip', `Disco ${number}`, `20${number.padStart(2, '0')}`));

        expect([...suggestTags(files, KINDS).names.values()]).toStrictEqual([
            'Disco 1',
            'Disco 2',
            'Disco 10',
            '2001',
            '2002',
            '2010',
        ]);
    });

    it('should make a tag of any folder', () => {
        expect(toTagName(`  Mis   ${'a'.repeat(80)}`)).toBe(`Mis ${'a'.repeat(60)}`);
    });
});

describe('planFolders', () => {
    const plan = (paths: string[], without: string[] = []) =>
        planFolders(paths, (key) => !without.includes(key)).map(({ name, parent }) => [name, parent]);

    it('should make the same tree, with each one after the one that has it', () => {
        expect(plan(['Trabajo/Roma', 'fotos/roma/dia 1', 'Fotos/Roma/Dia 1', ''])).toStrictEqual([
            ['Fotos', undefined],
            ['Trabajo', undefined],
            ['Roma', 0],
            ['Roma', 1],
            ['Dia 1', 2],
        ]);
    });

    it('should skip the ones that are not wanted, and the ones that would show the same', () => {
        expect(plan(['Fotos/2024/Roma', 'Fotos/Fotos'], ['2024'])).toStrictEqual([
            ['Fotos', undefined],
            ['Roma', 0],
        ]);
        expect(plan(['Fotos/2024/Roma'], ['fotos', '2024', 'roma'])).toStrictEqual([]);
    });

    it('should not make more than what anybody has', () => {
        expect(plan(Array.from({ length: 1200 }, (_, index) => `Discos/${index}`))).toHaveLength(1000);
    });
});
