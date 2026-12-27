import { Area, AREAS, Level, Permission, Profile } from '@package';

export type Levels = Record<Area, Level | 'none'>;

export const AREA_NAMES = Object.keys(AREAS) as Area[];

/** Everything that `configure` brings, and what each level includes */
export function hasPermission(permissions: readonly Permission[], permission: Permission) {
    return permissions.includes('configure') || permissions.includes(permission);
}

/** What some permissions let do in each area, as it is chosen in the screen */
export function toLevels(permissions: readonly Permission[]): Levels {
    const level = (area: Area) =>
        [...(AREAS[area] as readonly Level[])]
            .reverse()
            .find((one) => hasPermission(permissions, `${area}:${one}` as Permission)) ?? 'none';

    return Object.fromEntries(AREA_NAMES.map((area) => [area, level(area)])) as Levels;
}

/** Nobody can give what it does not have */
export function covers(mine: readonly Permission[], { permissions }: Pick<Profile, 'permissions'>) {
    return permissions.every((permission) => hasPermission(mine, permission));
}
