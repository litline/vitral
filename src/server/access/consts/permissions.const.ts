import { Area, AREAS, Level, Permission } from '../../../package';

/** What gives each permission of the whole application in `Application:vitral`, and what to ask for it */
export const APPLICATION_PERMISSIONS = [
    { permission: 'use', relation: 'app.use', check: 'use' },
    { permission: 'configure', relation: 'app.configure', check: 'configure' },
    { permission: 'members', relation: 'app.manage_members', check: 'manageMembers' },
] as const;

/** Start of the relations of `Resource:vitral/<area>` that give each level, and what to ask for it */
const LEVELS: Record<Level, { relations: string[]; check: string }> = {
    view: { relations: ['viewers', 'editors', 'owners'], check: 'read' },
    manage: { relations: ['editors', 'owners'], check: 'update' },
};

/** Every permission that belongs to an area */
export const AREA_PERMISSIONS = (Object.entries(AREAS) as [Area, readonly Level[]][]).flatMap(([area, levels]) =>
    levels.map((level) => ({ permission: `${area}:${level}` as Permission, area, ...LEVELS[level] })),
);

export const PERMISSIONS: Permission[] = [
    ...APPLICATION_PERMISSIONS.map(({ permission }) => permission),
    ...AREA_PERMISSIONS.map(({ permission }) => permission),
];
