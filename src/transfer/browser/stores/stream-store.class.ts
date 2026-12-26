import { IDownloadStore, NotSavedError } from './download-store.interface';

/** Parts in memory waiting for the ones before */
const WINDOW = 12;
/** Firefox stops a service worker that receives nothing for 30 seconds, and the file is left halfway */
const PING = 5000;

/** Where `public/download-worker.js` listens. It is not a route of the server */
const SCOPE = '/saving/';

async function activeWorker(): Promise<ServiceWorker> {
    const registration = await navigator.serviceWorker.register('/download-worker.js', { scope: SCOPE });
    const worker = registration.active ?? registration.waiting ?? registration.installing!;

    while (worker.state !== 'activated') {
        if (worker.state === 'redundant') {
            throw new NotSavedError('The service worker was not installed');
        }

        await new Promise((resolve) => worker.addEventListener('statechange', resolve, { once: true }));
    }

    return worker;
}

/**
 * As a normal download of the browser, through a service worker. It needs no copy, but it takes the parts in order and
 * it can not go on after closing the page
 */
export class StreamStore implements IDownloadStore {
    public broken = false;
    public onRoom?: () => void;
    public onBroken?: (error: unknown) => void;

    private readonly parts = new Map<number, Uint8Array<ArrayBuffer>>();
    private following = 0;
    private asked = false;
    private readonly closed: Promise<void>;
    private readonly ping: ReturnType<typeof setInterval>;

    constructor(
        private readonly port: MessagePort,
        private readonly total: number,
    ) {
        this.ping = setInterval(() => port.postMessage({ type: 'ping' }), PING);
        this.closed = new Promise((resolve) => {
            port.onmessage = ({ data: { type } }: MessageEvent<{ type: 'pull' | 'closed' | 'cancelled' }>) => {
                if (type === 'pull') {
                    this.asked = true;
                    this.give();
                } else if (type === 'closed') {
                    this.end();
                    resolve();
                } else {
                    this.break();
                }
            };
        });
    }

    public static async open(name: string, size: number, parts: number): Promise<StreamStore> {
        const worker = await activeWorker();
        const id = crypto.randomUUID();
        const { port1, port2 } = new MessageChannel();

        await new Promise<void>((resolve) => {
            port1.onmessage = () => resolve();
            worker.postMessage({ id, name, size }, [port2]);
        });
        const store = new StreamStore(port1, parts);
        const frame = document.createElement('iframe');

        frame.hidden = true;
        frame.src = `${SCOPE}${id}`;
        document.body.append(frame);
        // Removing it does not stop the download once it has started
        setTimeout(() => frame.remove(), 60_000);

        return store;
    }

    public accepts(part: number) {
        return part < this.following + WINDOW;
    }

    /** It does not wait for the browser to take it: the connection can bring another part meanwhile */
    public write(part: number, _offset: number, data: Uint8Array<ArrayBuffer>) {
        if (this.broken) {
            return Promise.reject(new NotSavedError('The download was cancelled'));
        }

        this.parts.set(part, data);
        this.give();

        return Promise.resolve();
    }

    public finish() {
        return this.closed;
    }

    public async discard() {
        this.port.postMessage({ type: 'abort' });
        this.end();
    }

    private give() {
        if (!this.asked) {
            return;
        }

        if (this.following === this.total) {
            this.asked = false;
            this.port.postMessage({ type: 'end' });
            return;
        }

        const data = this.parts.get(this.following);

        if (data) {
            this.asked = false;
            this.parts.delete(this.following++);
            this.port.postMessage({ type: 'part', data }, [data.buffer]);
            this.onRoom?.();
        }
    }

    private break() {
        this.broken = true;
        this.end();
        this.onBroken?.(new NotSavedError('The download was cancelled'));
    }

    private end() {
        clearInterval(this.ping);
        this.parts.clear();
        this.port.close();
    }
}
