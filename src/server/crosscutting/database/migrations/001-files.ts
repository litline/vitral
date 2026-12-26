export const FILES = [
    `create table users (
        id uuid primary key, -- identity of Ory
        name text not null,
        email text,
        quota bigint check (quota >= 0), -- null: the default one
        created_at timestamptz not null default now(),
        last_seen_at timestamptz not null default now()
    )`,
    `create table sessions (
        id text primary key, -- SHA-256 of the cookie: reading the table does not give any session
        user_id uuid not null references users on delete cascade,
        id_token text,
        refresh_token text,
        checked_at timestamptz not null default now(), -- last time Ory said it is still valid
        expires_at timestamptz not null
    )`,
    'create index sessions_user on sessions (user_id)',
    `create table files (
        id uuid primary key,
        owner_id uuid not null references users,
        name text not null,
        size bigint not null check (size >= 0),
        media_type text not null default '',
        modified_at timestamptz,
        blob_id text not null,
        created_at timestamptz not null default now()
    )`,
    'create index files_owner on files (owner_id, created_at desc, id desc) include (size)',
    `create table uploads (
        id uuid primary key,
        owner_id uuid not null references users,
        name text not null,
        size bigint not null check (size >= 0),
        media_type text not null default '',
        modified_at timestamptz,
        part_size int not null,
        created_at timestamptz not null default now(),
        updated_at timestamptz not null default now()
    )`,
    'create index uploads_owner on uploads (owner_id)',
    `create table upload_parts (
        upload_id uuid not null references uploads on delete cascade,
        number int not null,
        blob_id text not null,
        sha256 text not null,
        primary key (upload_id, number)
    )`,
    `create table blob_deletions (
        blob_id text primary key,
        attempts int not null default 0,
        next_attempt_at timestamptz not null default now()
    )`,
    'create table settings (key text primary key, value bigint not null)',
];
