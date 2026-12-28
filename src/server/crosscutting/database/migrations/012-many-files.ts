/** What read every file to find a few of them */
export const MANY_FILES = [
    // To know which blobs of Block IO nobody has, a thousand at a time
    'create index files_blob on files (blob_id)',
    // What everybody sees, without reading the files: how many there are, and where each page starts
    `create index files_seen on files (owner_id, created_at desc, id desc) include (tag_ids)
        where ready and trashed_at is null`,
    // The ones without classifying are few next to all of them
    'create index files_drafts on files (owner_id, created_at desc, id desc) where not ready and trashed_at is null',
];
