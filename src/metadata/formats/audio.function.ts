import { FileMetadata } from '../../package';

/** Songs. The library knows every format, and it is only loaded when there is one */
export async function readAudio(blob: Blob): Promise<FileMetadata> {
    const { parseBlob } = await import('music-metadata');
    const { common, format } = await parseBlob(blob, { skipCovers: true });

    return { title: common.title, artist: common.artist, album: common.album, duration: format.duration };
}
