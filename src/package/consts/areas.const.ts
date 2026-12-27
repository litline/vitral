/**
 * Parts of Vitral that are given apart, with what can be done in each one. In Keto they are `Resource:vitral/<area>`:
 * `view` is its permission `read`, and `manage`, which includes it, is `update`
 */
export const AREAS = {
    uploads: ['manage'],
    sharing: ['manage'],
    people: ['view', 'manage'],
    storage: ['view', 'manage'],
    links: ['view', 'manage'],
    claims: ['view', 'manage'],
    activity: ['view'],
} as const;

export type Area = keyof typeof AREAS;
export type Level = 'view' | 'manage';
