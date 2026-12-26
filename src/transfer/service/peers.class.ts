import type { DataChannel, PeerConnection } from 'node-datachannel';
import * as webrtc from 'node-datachannel';

import { IOffer } from '../protocol/link.type';

import { ChannelSession, IChannel, ISessionOptions } from './channel-session.class';

/** Of each person. The browsers open up to 16, and two tabs are normal */
const MAX_PER_USER = 40;
/** Each one can have a part in memory, of 16 MiB */
const MAX_PEERS = 120;

/** Without an answer of a STUN server, what is known is sent anyway */
const GATHERING_TIMEOUT = 3000;
/** Somebody that never arrived */
const CONNECTING_TIMEOUT = 30_000;

/** Room for connections that are far: with the default values they stay at a few Mbps (docs/diseno.md, section 5) */
webrtc.setSctpSettings({
    sendBufferSize: 4 << 20,
    recvBufferSize: 8 << 20,
    maxChunksOnQueue: 65_536,
    initialCongestionWindow: 64,
    maxBurst: 64,
    congestionControlModule: 1,
});

/** The direct connections with the browsers */
export class Peers {
    private readonly peers = new Map<PeerConnection, string>();

    constructor(private readonly options: ISessionOptions) {}

    public get size() {
        return this.peers.size;
    }

    /** Takes the offer of a browser. Returns the answer, or nothing when there are too many */
    public accept({ id, user, sdp, stunUrls }: IOffer): Promise<string | undefined> {
        const mine = [...this.peers.values()].filter((other) => other === user).length;

        if (mine >= MAX_PER_USER || this.peers.size >= MAX_PEERS) {
            return Promise.resolve(undefined);
        }

        const peer = new webrtc.PeerConnection(id, { iceServers: stunUrls, maxMessageSize: 262_144 });
        const close = () => {
            clearTimeout(arriving);

            // Not from inside of its own events
            if (this.peers.delete(peer)) {
                setImmediate(() => peer.close());
            }
        };
        const arriving = setTimeout(close, CONNECTING_TIMEOUT);

        this.peers.set(peer, user);
        peer.onStateChange((state) => {
            if (state === 'connected') {
                clearTimeout(arriving);
            } else if (state === 'closed' || state === 'failed' || state === 'disconnected') {
                close();
            }
        });
        peer.onDataChannel((channel) => this.serve(channel, user));

        return new Promise((resolve) => {
            const answer = () => {
                clearTimeout(gathering);
                resolve(this.peers.has(peer) ? peer.localDescription()?.sdp : undefined);
            };
            const gathering = setTimeout(answer, GATHERING_TIMEOUT);

            peer.onGatheringStateChange((state) => state === 'complete' && answer());

            try {
                peer.setRemoteDescription(sdp, 'offer');
            } catch {
                // It is not a session description
                close();
                answer();
            }
        });
    }

    public close() {
        this.peers.forEach((_, peer) => peer.close());
        this.peers.clear();
        webrtc.cleanup();
    }

    private serve(channel: DataChannel, user: string) {
        let waiting: { resolve: () => void; reject: (error: Error) => void }[] = [];
        const adapter: IChannel = {
            sendText: (text) => void channel.sendMessage(text),
            sendBinary: (data) => void channel.sendMessageBinary(data),
            buffered: () => channel.bufferedAmount(),
            drained: () =>
                new Promise((resolve, reject) => {
                    if (channel.isOpen()) {
                        waiting.push({ resolve, reject });
                    } else {
                        reject(new Error('Channel closed'));
                    }
                }),
        };
        const session = new ChannelSession(adapter, user, this.options);

        channel.setBufferedAmountLowThreshold(262_144);
        channel.onBufferedAmountLow(() => {
            waiting.forEach(({ resolve }) => resolve());
            waiting = [];
        });
        channel.onClosed(() => {
            waiting.forEach(({ reject }) => reject(new Error('Channel closed')));
            waiting = [];
        });
        channel.onMessage((message) =>
            session
                .receive(typeof message === 'string' ? message : new Uint8Array(message as ArrayBuffer))
                .catch(this.options.onError),
        );
    }
}
