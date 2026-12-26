import { HEARTBEAT, IOffer, IOfferAnswer, IStoredPart, IStoredPartAnswer } from '../protocol/link.type';

export interface IApiLinkEvents {
    onOffer(offer: IOffer): Promise<string | undefined>;
    onConnected(): void;
    /** It tries again by itself */
    onLost(error: unknown): void;
}

/** Complete events of a text, and what is left for the next one */
export function readEvents(text: string): { offers: IOffer[]; rest: string } {
    const events = text.split('\n\n');
    const rest = events.pop()!;

    return {
        rest,
        offers: events.filter((event) => event.startsWith('data: ')).map((event) => JSON.parse(event.slice(6)) as IOffer),
    };
}

/** The connection with the API. We call it, so nothing has to be able to reach the network of the node */
export class ApiLink {
    private readonly stopped = new AbortController();

    constructor(
        private readonly url: string,
        private readonly secret: string,
        private readonly retryDelay = 2000,
    ) {}

    /** Listens until it is stopped */
    public async listen(events: IApiLinkEvents): Promise<void> {
        while (!this.stopped.signal.aborted) {
            try {
                await this.read(events);
                throw new Error('The API closed the connection');
            } catch (error) {
                if (!this.stopped.signal.aborted) {
                    events.onLost(error);
                    await new Promise((resolve) => setTimeout(resolve, this.retryDelay));
                }
            }
        }
    }

    public stop() {
        this.stopped.abort();
    }

    /** `false`: the API already had it. `undefined`: the upload does not exist anymore */
    public async store(upload: string, part: IStoredPart): Promise<boolean | undefined> {
        const response = await this.post(`/uploads/${upload}/parts`, part);

        if (response.status === 404) {
            return undefined;
        }

        if (!response.ok) {
            throw Object.assign(new Error('The API did not take the part'), { response });
        }

        return ((await response.json()) as IStoredPartAnswer).needed;
    }

    private async read({ onOffer, onConnected, onLost }: IApiLinkEvents) {
        const silence = new AbortController();
        // A connection can die without anybody closing it
        const restart = () => setTimeout(() => silence.abort(new Error('The API is silent')), HEARTBEAT * 3);
        let timer = restart();

        try {
            const response = await fetch(`${this.url}/offers`, {
                headers: this.headers(),
                signal: AbortSignal.any([silence.signal, this.stopped.signal]),
            });

            if (!response.ok || !response.body) {
                throw Object.assign(new Error('The API refused the connection'), { response });
            }

            onConnected();
            let pending = '';

            for await (const chunk of response.body.pipeThrough(new TextDecoderStream())) {
                clearTimeout(timer);
                timer = restart();
                const { offers, rest } = readEvents(pending + chunk);
                pending = rest;

                offers.forEach((offer) => {
                    onOffer(offer)
                        .then((sdp) => this.post(`/answers/${offer.id}`, { sdp } satisfies IOfferAnswer))
                        .catch(onLost);
                });
            }
        } finally {
            clearTimeout(timer);
        }
    }

    private post(path: string, body: object) {
        return fetch(`${this.url}${path}`, {
            method: 'POST',
            headers: { ...this.headers(), 'content-type': 'application/json' },
            body: JSON.stringify(body),
            signal: AbortSignal.timeout(30_000),
        });
    }

    private headers() {
        return { authorization: `Bearer ${this.secret}` };
    }
}
