export const SHARE_NEWS = [
    `alter table shares
        add column opened int not null default 0, -- how many times. Never who
        add column opened_at timestamptz -- the last one`,
    // It is not in the folder anymore, and its owner wants it in the link
    'alter table share_files add column kept boolean not null default false',
];
