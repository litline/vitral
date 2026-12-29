import type { DataChannel, PeerConnection, RtcConfig } from 'node-datachannel';
import * as webrtc from 'node-datachannel';

import { readDoors, writeDoors } from '../protocol/doors.function';
import { IOffer } from '../protocol/link.type';

import { ChannelSession, IChannel, ISessionOptions } from './channel-session.class';
import { DoorKeeper, IBehind, IBehindPeer, IDoorsResult } from './door-keeper.class';
import { hasRoom } from './has-room.function';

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

interface IPeerEvents {
    onOpen?(): void;
    onClose?(): void;
}

export interface IPeersOptions extends ISessionOptions {
    onDoors(result: IDoorsResult): void;
}

/** The direct connections with the browsers */
export class Peers {
    /** Whose they are. The doors that have not opened are of nobody: only one of them will be used */
    private readonly peers = new Map<PeerConnection, string | undefined>();
    private readonly keeper: DoorKeeper;
    private lastDoor = 0;

    constructor(private readonly options: IPeersOptions) {
        this.keeper = new DoorKeeper({
            accept: (connection, user) => this.behind(connection, user),
            onResult: (result) => options.onDoors(result),
        });
    }

    public get size() {
        return this.users().length;
    }

    /** Takes the offer of a browser. Returns the answer, or nothing when there are too many */
    public async accept(offer: IOffer): Promise<string | undefined> {
        if (!hasRoom(offer.user, this.users())) {
            return undefined;
        }

        const { sdp, doors } = readDoors(offer.sdp);
        const peer = this.create(offer.id, offer.user, { iceServers: offer.stunUrls });
        const [answer, ours] = await Promise.all([
            this.answer(peer, sdp),
            doors.length ? this.keeper.open({ ...offer, sdp }, doors) : undefined,
        ]);

        return answer && ours ? writeDoors(answer, ours.doors, ours.at) : answer;
    }

    public close() {
        this.peers.forEach((_, peer) => peer.close());
        this.peers.clear();
        webrtc.cleanup();
    }

    private users() {
        return [...this.peers.values()].filter((user) => user !== undefined);
    }

    /** All the doors share a port, and only the front can reach it */
    private async behind({ sdp, port, onOpen, onClose }: IBehind, user: string): Promise<IBehindPeer> {
        const peer = this.create(
            `door-${++this.lastDoor}`,
            user,
            { bindAddress: '127.0.0.1', enableIceUdpMux: true, iceServers: [], portRangeBegin: port, portRangeEnd: port },
            { onOpen, onClose },
        );

        return { sdp: await this.answer(peer, sdp), close: () => this.end(peer) };
    }

    private create(id: string, user: string, config: RtcConfig, events?: IPeerEvents) {
        const peer = new webrtc.PeerConnection(id, { maxMessageSize: 262_144, ...config });
        const close = () => {
            clearTimeout(arriving);

            if (this.end(peer)) {
                events?.onClose?.();
            }
        };
        const arriving = setTimeout(close, CONNECTING_TIMEOUT);

        this.peers.set(peer, events ? undefined : user);
        peer.onStateChange((state) => {
            if (state === 'connected') {
                clearTimeout(arriving);

                if (this.peers.has(peer)) {
                    this.peers.set(peer, user);
                    events?.onOpen?.();
                }
            } else if (state === 'closed' || state === 'failed' || state === 'disconnected') {
                close();
            }
        });
        peer.onDataChannel((channel) => this.serve(channel, user));

        return peer;
    }

    private end(peer: PeerConnection) {
        const there = this.peers.delete(peer);

        if (there) {
            // Not from inside of its own events
            setImmediate(() => peer.close());
        }

        return there;
    }

    private answer(peer: PeerConnection, offer: string) {
        return new Promise<string | undefined>((resolve) => {
            const answer = () => {
                clearTimeout(gathering);
                resolve(this.peers.has(peer) ? peer.localDescription()?.sdp : undefined);
            };
            const gathering = setTimeout(answer, GATHERING_TIMEOUT);

            peer.onGatheringStateChange((state) => state === 'complete' && answer());

            try {
                peer.setRemoteDescription(offer, 'offer');
            } catch {
                // It is not a session description
                this.end(peer);
                answer();
            }
        });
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
