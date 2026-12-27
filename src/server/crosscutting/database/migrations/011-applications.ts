/** Other applications also keep files here. Each one has a row in `users`, so files, tags and limits work the same */
export const APPLICATIONS = [
    `create table applications (
        client_id text primary key, -- in Hydra, and ServiceAccount:<client_id> in Keto
        user_id uuid not null unique references users on delete cascade,
        created_at timestamptz not null default now()
    )`,
];
