/**
 * Service worker that turns the parts of a page into a normal download of the browser
 * (src/transfer/browser/stores/stream-store.class.ts). It only sees the addresses of `/saving/`, and it asks for the
 * next part when the disk has room for it
 */
const downloads = new Map();

addEventListener('install', () => skipWaiting());

addEventListener('message', ({ data: { id, name, size }, ports: [port] }) => {
    downloads.set(id, { name, size, port });
    port.postMessage({ type: 'ready' });
});

addEventListener('fetch', (event) => {
    const id = new URL(event.request.url).pathname.split('/').pop();
    const download = downloads.get(id);

    downloads.delete(id);

    if (!download) {
        event.respondWith(new Response(null, { status: 410 }));
        return;
    }

    const { name, size, port } = download;
    let controller;
    let resolvePull = () => {};

    port.onmessage = ({ data: { type, data } }) => {
        if (type === 'part') {
            controller.enqueue(data);
            resolvePull();
        } else if (type === 'end') {
            controller.close();
            port.postMessage({ type: 'closed' });
            resolvePull();
        } else if (type === 'abort') {
            controller.error(new Error('Cancelled'));
            resolvePull();
        }
        // `ping`: only to keep this awake
    };

    const body = new ReadableStream(
        {
            start: (streamController) => {
                controller = streamController;
            },
            pull: () =>
                new Promise((resolve) => {
                    resolvePull = resolve;
                    port.postMessage({ type: 'pull' });
                }),
            cancel: () => port.postMessage({ type: 'cancelled' }),
        },
        { highWaterMark: 1 },
    );

    event.respondWith(
        new Response(body, {
            headers: {
                'Content-Type': 'application/octet-stream',
                'Content-Length': String(size),
                'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(name).replace(
                    /['()*]/g,
                    (letter) => `%${letter.charCodeAt(0).toString(16).toUpperCase()}`,
                )}`,
            },
        }),
    );
});
