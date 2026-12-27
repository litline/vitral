import { timeAgo } from './time-ago.function';

describe('timeAgo', () => {
    const now = Date.parse('2026-12-27T12:00:00Z');

    it.each([
        ['2026-12-27T12:00:05Z', 'ahora'],
        ['2026-12-27T11:59:30Z', 'ahora'],
        ['2026-12-27T11:55:00Z', 'hace 5 minutos'],
        ['2026-12-27T09:30:00Z', 'hace 2 horas'],
        ['2026-12-26T11:00:00Z', 'ayer'],
        ['2026-12-17T12:00:00Z', 'hace 10 días'],
    ])('should say when %s was', (at, text) => {
        expect(timeAgo(at, 'es', now)).toBe(text);
    });
});
