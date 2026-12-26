export const TAGS = [
    `create table tags (
        id int generated always as identity primary key,
        owner_id uuid not null references users,
        name text not null,
        hue text not null
    )`,
    'create unique index tags_name on tags (owner_id, lower(name))',
    `create table folders (
        id uuid primary key,
        owner_id uuid not null references users,
        parent_id uuid references folders,
        name text not null,
        rule jsonb not null -- FolderRule: with ids, so renaming breaks nothing
    )`,
    `create unique index folders_name on folders
        (owner_id, coalesce(parent_id, '00000000-0000-0000-0000-000000000000'), lower(name))`,
    // Nothing checks that the tags exist: whoever deletes one takes it off its files. Always in order
    `alter table files
        add column description text not null default '',
        add column tag_ids int[] not null default '{}',
        add column ready boolean not null default true,
        add column trashed_at timestamptz`,
    'create index files_tags on files using gin (tag_ids)',
    'create index files_trash on files (owner_id, trashed_at desc, id desc) where trashed_at is not null',
    // What the user writes while it is uploading
    `alter table uploads
        add column description text not null default '',
        add column tag_ids int[] not null default '{}',
        add column ready boolean not null default false,
        add column original_name text`,
    'update uploads set original_name = name',
    'alter table uploads alter column original_name set not null',
];
