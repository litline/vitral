import { LL_HUES, LlHue, llHueOf } from '@litline/design/core';

import { Folder, RuleItem, Tag } from '@package';

import { ruleTags } from '../../../../rules/named-folders.function';

/** What is needed of a folder to know its color */
export type Colored = Pick<Folder, 'id' | 'parentId' | 'rule'>;

/** `gray` is for what has none */
const COLORS = LL_HUES.filter((hue) => hue !== 'gray');

/**
 * The color of each tag. The ones that nobody chose follow the folders: each main folder has its own, and everything
 * inside of it has the same one. Without a folder they are gray, so a color always says where something is
 */
export function tagHues(tags: Pick<Tag, 'id' | 'name' | 'hue'>[], folders: Colored[]): Map<number, LlHue> {
    const hues = new Map(tags.flatMap(({ id, hue }) => (hue ? [[id, hue] as const] : [])));
    const names = new Map(tags.map(({ id, name }) => [id, name]));
    const byId = new Map(folders.map((folder) => [folder.id, folder]));
    const inside = new Map<string | null, Colored[]>();
    const without = ({ rule }: Colored) =>
        ruleTags({ all: rule.all, none: [] }).filter((id) => names.has(id) && !hues.has(id));
    const hueOf = (item?: RuleItem): LlHue => {
        if (!item) {
            return 'gray';
        }

        return 'tag' in item ? (hues.get(item.tag) ?? 'gray') : hueOf(byId.get(item.folder)?.rule.all[0]?.any[0]);
    };

    folders.forEach((folder) => inside.set(folder.parentId, [...(inside.get(folder.parentId) ?? []), folder]));

    const main = inside.get(null) ?? [];
    const used = new Set(main.flatMap(({ rule }) => ruleTags(rule)).flatMap((id) => hues.get(id) ?? []));

    // By age: a new folder does not change the color of the others
    for (const id of [...new Set(main.flatMap(without))].sort((a, b) => a - b)) {
        const own = llHueOf(names.get(id)!);

        // They are only repeated when there are no more
        if (COLORS.every((hue) => used.has(hue))) {
            used.clear();
        }

        const hue = used.has(own) ? COLORS.find((one) => !used.has(one))! : own;

        used.add(hue);
        hues.set(id, hue);
    }

    // By levels: a tag that is in several takes the one that is nearer to the root
    for (let level = main; level.length; ) {
        level = level.flatMap((parent) => {
            const children = inside.get(parent.id) ?? [];
            const hue = hueOf(parent.rule.all[0]?.any[0]);

            children.flatMap(without).forEach((id) => hues.set(id, hue));

            return children;
        });
    }

    return new Map(tags.map(({ id }) => [id, hues.get(id) ?? 'gray']));
}
