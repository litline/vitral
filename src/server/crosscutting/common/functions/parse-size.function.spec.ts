import { parseSize } from './parse-size.function';

describe('parseSize', () => {
    it.each([
        ['20GB', 20e9],
        ['20GiB', 21474836480],
        ['1.5 tb', 1.5e12],
        ['1024', 1024],
        ['0', 0],
    ])('should understand %s', (value, expected) => {
        expect(parseSize(value)).toBe(expected);
    });

    it.each(['', 'lots', '20 XB', '-1GB'])('should refuse "%s"', (value) => {
        expect(() => parseSize(value)).toThrow('is not a size');
    });
});
