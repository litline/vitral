/** Permissions are in Keto, with the profiles that give them. Here is only what Keto can not store: amounts and titles */
export const PROFILES = [
    `create table profiles (
        name text primary key, -- Role:vitral/<name> in Keto
        title text,
        quota bigint check (quota >= 0), -- null, in the three of them: it says nothing
        max_file bigint check (max_file >= 0),
        max_links int check (max_links >= 0)
    )`,
    `alter table users
        add column max_file bigint check (max_file >= 0), -- as the quota: null when it has none of its own
        add column max_links int check (max_links >= 0)`,
    // Whoever could not share stays the same, now that it is a permission of Keto
    'update users set max_links = 0 where not can_share',
    'alter table users drop column can_share',
    `create table activity (
        id bigint generated always as identity primary key,
        at timestamptz not null default now(),
        actor_id uuid, -- null: it was changed outside of Vitral
        action text not null,
        target_id text, -- the person it was done to
        details jsonb not null default '{}'
    )`,
    // What there was in Keto the last time, to write what has changed
    `create table access_seen (
        profile text not null,
        kind text not null check (kind in ('member', 'permission')),
        value text not null,
        primary key (profile, kind, value)
    )`,
];
