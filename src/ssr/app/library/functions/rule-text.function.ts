import { FolderRule, RuleItem } from '@package';

/** `foto y (2025 o 2026)`. What is left out goes apart, because how it is said depends on the language */
export function ruleText({ all, none }: FolderRule, nameOf: (item: RuleItem) => string, locale: string) {
    const some = new Intl.ListFormat(locale, { type: 'disjunction' });
    const every = new Intl.ListFormat(locale, { type: 'conjunction' });
    const groups = all.map(({ any }) => {
        const names = some.format(any.map(nameOf));

        return any.length > 1 && all.length > 1 ? `(${names})` : names;
    });

    return { all: every.format(groups), none: some.format(none.map(nameOf)) };
}
