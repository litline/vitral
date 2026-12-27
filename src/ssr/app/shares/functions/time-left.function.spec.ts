import { timeLeft } from './time-left.function';

const now = Date.parse('2026-12-27T10:00:00Z');

describe('timeLeft', () => {
    it.each([
        ['2027-01-26T09:59:00Z', 'dentro de 30 días', false],
        ['2026-12-28T11:00:00Z', 'dentro de 1 día', true],
        ['2026-12-29T09:00:00Z', 'dentro de 1 día', true],
        ['2026-12-27T15:30:00Z', 'dentro de 5 horas', true],
        ['2026-12-27T10:05:00Z', 'dentro de 1 hora', true],
    ])('should say %s as "%s"', (date, text, soon) => {
        expect(timeLeft(date, 'es', now)).toStrictEqual({ text, soon });
    });
});
