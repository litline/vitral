export const SHARES = [
    'alter table users add column can_share boolean not null default true',
    `create table shares (
        id uuid primary key,
        owner_id uuid not null references users,
        title text not null,
        note text not null default '',
        folder_id uuid references folders on delete set null, -- where it came from
        secret_hash text not null, -- SHA-256: what is asked for when it is opened
        secret_sealed text not null, -- ciphered with a key of the server, to copy the link again
        password_hash text, -- scrypt
        created_at timestamptz not null default now(),
        expires_at timestamptz,
        closed_at timestamptz, -- for ever
        closed_by text check (closed_by in ('owner', 'claim', 'admin')),
        closed_reason text,
        listed boolean not null default true, -- false: its owner took it off the list
        attempts int not null default 0, -- wrong passwords
        attempts_since timestamptz not null default now()
    )`,
    'create index shares_owner on shares (owner_id, created_at desc)',
    // What there was when it was created, and not what the folder has now
    `create table share_files (
        share_id uuid not null references shares on delete cascade,
        file_id uuid not null references files on delete cascade,
        path jsonb not null default '[]', -- names of the folders inside of the link
        removed_at timestamptz, -- its owner took it out
        primary key (share_id, file_id)
    )`,
    'create index share_files_file on share_files (file_id)',
    `create table claims (
        id uuid primary key,
        share_id uuid not null references shares,
        key_hash text, -- SHA-256 of what is in the private address
        reason text not null check (reason in ('copyright', 'other')),
        name text,
        email text,
        work text,
        text text not null,
        state text not null default 'open' check (state in ('open', 'accepted', 'rejected')),
        answer text,
        blocking boolean not null default false, -- its files can not be shared
        created_at timestamptz not null default now(),
        decided_at timestamptz
    )`,
    'create index claims_share on claims (share_id)',
    // The name stays when the file is deleted
    `create table claim_files (
        claim_id uuid not null references claims on delete cascade,
        file_id uuid references files on delete set null,
        name text not null
    )`,
    'create index claim_files_claim on claim_files (claim_id)',
    'create index claim_files_file on claim_files (file_id)',
];
