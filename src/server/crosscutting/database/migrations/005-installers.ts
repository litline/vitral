/** The app, as each system installs it. Only the last one of each format */
export const INSTALLERS = [
    `create table installers (
        format text primary key,
        name text not null unique,
        version text not null,
        size bigint not null,
        sha256 text not null,
        blob_id text not null unique,
        published_at timestamptz not null default now()
    )`,
];
