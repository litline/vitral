import { formatBytes } from './format-bytes.function';

describe('formatBytes', () => {
    it.each([
        [0, '0 B'],
        [999, '999 B'],
        [1000, '1 kB'],
        [48_230_000, '48,2 MB'],
        [212_400_000, '212 MB'],
        [20_000_000_000, '20 GB'],
        [1_500_000_000_000, '1,5 TB'],
    ])('should write %d as %s', (bytes, text) => {
        expect(formatBytes(bytes, 'es')).toBe(text);
    });
});
