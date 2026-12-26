export type FileKind = 'document' | 'music' | 'photo' | 'video';

/** By its type or, when the browser does not know it, by its extension */
const KINDS: [FileKind, RegExp, RegExp][] = [
    // Most of the SVG files are drawings and icons
    ['photo', /^image\/(?!svg|x-icon|vnd)/, /\.(arw|avif|cr[23]|dng|heic|heif|jpe?g|nef|orf|raf|rw2|tiff?|webp)$/i],
    ['video', /^video\//, /\.(3gp|avi|m4v|mkv|mov|mp4|mts|webm|wmv)$/i],
    ['music', /^audio\//, /\.(aac|flac|m4a|mp3|oga|ogg|opus|wav|wma)$/i],
    [
        'document',
        /^application\/(pdf|epub|msword|rtf|vnd\.(ms-|oasis|openxmlformats))/,
        /\.(docx?|epub|md|od[pst]|pdf|pptx?|rtf|txt|xlsx?)$/i,
    ],
];

export function kindOf({ name, type }: { name: string; type: string }): FileKind | undefined {
    return KINDS.find(([, types, names]) => types.test(type) || names.test(name))?.[0];
}
