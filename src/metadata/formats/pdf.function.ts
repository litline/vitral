import { FileMetadata } from '../../package';

const CHUNK = 256 * 1024;

/** The library is big: it is only loaded when there is a PDF, and only reads the pieces it needs */
export async function readPdf(blob: Blob): Promise<FileMetadata> {
    const [{ getDocument, PDFDataRangeTransport }, worker] = await Promise.all([
        import('pdfjs-dist/legacy/build/pdf.mjs'),
        // @ts-expect-error: it has no types
        import('pdfjs-dist/legacy/build/pdf.worker.mjs'),
    ]);

    // Without a thread of its own: nothing is painted here
    (globalThis as { pdfjsWorker?: unknown }).pdfjsWorker = worker;

    class BlobTransport extends PDFDataRangeTransport {
        public override requestDataRange(begin: number, end: number) {
            void blob
                .slice(begin, end)
                .arrayBuffer()
                .then((data) => this.onDataRange(begin, new Uint8Array(data)));
        }
    }

    const start = new Uint8Array(await blob.slice(0, CHUNK).arrayBuffer());
    const task = getDocument({
        range: new BlobTransport(blob.size, start),
        rangeChunkSize: CHUNK,
        disableAutoFetch: true,
        disableStream: true,
        verbosity: 0,
    });

    try {
        const document = await task.promise;
        const { info } = (await document.getMetadata()) as { info: { Title?: string; Author?: string } };

        return { pages: document.numPages, title: info.Title, author: info.Author };
    } finally {
        await task.destroy();
    }
}
