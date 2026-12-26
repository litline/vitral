import { partCount, partLength } from './parts.function';

describe('parts', () => {
    it.each([
        [0, 0],
        [1, 1],
        [4, 1],
        [5, 2],
    ])('should cut %i bytes in %i parts of 4', (size, expected) => {
        expect(partCount(size, 4)).toBe(expected);
    });

    it('should leave the rest for the last one, and nothing after it', () => {
        expect([0, 1, 2, 3].map((number) => partLength(9, 4, number))).toStrictEqual([4, 4, 1, 0]);
    });
});
