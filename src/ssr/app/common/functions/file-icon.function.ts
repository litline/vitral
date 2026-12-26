/** Of the type, of the name, and the icon */
const ICONS: [RegExp, RegExp, string][] = [
    [/^image\//, /\.(arw|cr[23]|dng|heic|nef|psd|raf)$/i, 'image'],
    [/^video\//, /\.(mkv|mov|mts)$/i, 'movie'],
    [/^audio\//, /\.(flac|m4a|opus)$/i, 'music_note'],
    [/^application\/pdf/, /\.pdf$/i, 'picture_as_pdf'],
    [/zip|x-tar|compressed|x-rar/, /\.(7z|gz|rar|tar|tgz|xz|zip|zst)$/i, 'folder_zip'],
    [/^text\/|document|msword/, /\.(docx?|md|odt|rtf|txt)$/i, 'description'],
];

/** Icon of a file, by its type or, when the browser did not know it, by its extension */
export function fileIcon({ name, type = '' }: { name: string; type?: string }): string {
    return ICONS.find(([types, names]) => types.test(type) || names.test(name))?.[2] ?? 'draft';
}
