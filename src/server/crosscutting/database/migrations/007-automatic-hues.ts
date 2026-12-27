/**
 * A tag without a color takes the one of its folder. Until now every tag was saved with one, taken from its name with
 * FNV-1a: the ones that still have that one were not chosen by anybody, or they were and it is lost
 */
export const AUTOMATIC_HUES = [
    'alter table tags alter column hue drop not null',
    `with recursive hashes as (
        select id, name, 0 as read, 2166136261::bigint as hash from tags
        union all
        select id, name, read + 1, ((hash # ascii(substr(name, read + 1, 1))) * 16777619) & 4294967295
        from hashes where read < char_length(name)
     )
     update tags set hue = null from hashes
     where hashes.id = tags.id and read = char_length(tags.name)
        and hue = (array['green', 'blue', 'orange', 'pink', 'yellow', 'red'])[(hash % 6)::int + 1]`,
];
