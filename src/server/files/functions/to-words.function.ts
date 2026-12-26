/** What has to be found: without accents nor capital letters, as `search_text` is */
export const toWords = (text: string) =>
    text
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .split(/\s+/)
        .filter(Boolean)
        // Nobody writes more, and each one is another condition
        .slice(0, 10);

/** The name of a tag, in the same way */
export const PLAIN_NAME = `lower(regexp_replace(normalize(name, NFD), '[\\u0300-\\u036f]', '', 'g'))`;
