import { fileIcon } from './file-icon.function';

describe('fileIcon', () => {
    it.each([
        ['a', 'image/png', 'image'],
        ['DSC_0481.ARW', '', 'image'],
        ['a.mkv', '', 'movie'],
        ['a', 'audio/mpeg', 'music_note'],
        ['a.pdf', 'application/pdf', 'picture_as_pdf'],
        ['backup.tar.zst', '', 'folder_zip'],
        ['a.txt', 'text/plain', 'description'],
        ['zipper', '', 'draft'],
    ])('should give %s (%s) the icon %s', (name, type, icon) => {
        expect(fileIcon({ name, type })).toBe(icon);
    });
});
