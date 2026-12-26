/** Text to look for something as people write it: without accents nor capital letters. `toWords` does the same */
const plain = (sql: string) => `lower(regexp_replace(normalize(${sql}, NFD), '[\\u0300-\\u036f]', '', 'g'))`;
const read = (key: string) => `coalesce(metadata->>'${key}', '')`;
const SEARCHED = [
    'name',
    'description',
    'path',
    ...['camera', 'title', 'artist', 'album', 'author'].map(read),
    `left(${read('takenAt')}, 10)`,
].join(` || ' ' || `);

export const METADATA = [
    'alter table users add column remove_location boolean not null default false',
    ...['files', 'uploads'].map(
        (table) => `alter table ${table}
            add column path text not null default '', -- folders of the device: Fotos/Roma
            add column metadata jsonb not null default '{}', -- FileMetadata
            add column location jsonb -- FilePatch[]: how to take out where it was made. null: it does not say it`,
    ),
    // To know that a file is already here, although it has another name now
    'alter table files add column original_name text',
    'update files set original_name = name',
    'alter table files alter column original_name set not null',
    'create index files_original on files (owner_id, original_name, size)',
    `alter table files add column search_text text generated always as (${plain(SEARCHED)}) stored`,
];
