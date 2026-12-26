import { RuleItem } from '@package';

import { ruleText } from './rule-text.function';

describe('ruleText', () => {
    const items = (...ids: number[]) => ids.map((tag): RuleItem => ({ tag }));
    const text = (all: number[][], none: number[] = [], locale = 'es') =>
        ruleText(
            { all: all.map((ids) => ({ any: items(...ids) })), none: items(...none) },
            (item) => ['foto', '2025', '2026', 'trabajo'][(item as { tag: number }).tag],
            locale,
        );

    it('should be read in only one way', () => {
        expect(text([[0], [1, 2]], [3])).toStrictEqual({ all: 'foto y (2025 o 2026)', none: 'trabajo' });
        expect(text([[1, 2]]).all).toBe('2025 o 2026');
        expect(text([[0], [3]], [], 'en').all).toBe('foto and trabajo');
        expect(text([], [1, 2])).toStrictEqual({ all: '', none: '2025 o 2026' });
    });
});
