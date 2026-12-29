/** The addresses of this side are found in much less, unless a STUN server does not answer */
const GATHERING_TIMEOUT = 2500;

/** One side of WebRTC, with its channel */
export interface IPeer {
    peer: RTCPeerConnection;
    channel: RTCDataChannel;
}

/** Waits until `check` is true, looking at it each time that something of `type` happens. `false`: it took too long */
export const once = (target: EventTarget, type: string, milliseconds: number, check: () => boolean) =>
    new Promise<boolean>((resolve) => {
        const finish = (done: boolean) => {
            clearTimeout(timer);
            target.removeEventListener(type, look);
            resolve(done);
        };
        const look = () => check() && finish(true);
        const timer = setTimeout(() => finish(false), milliseconds);

        target.addEventListener(type, look);
        look();
    });

export const isOver = ({ connectionState }: RTCPeerConnection) =>
    // It could come back from `disconnected`, but opening another one is faster than waiting
    ['closed', 'disconnected', 'failed'].includes(connectionState);

/** A side that already knows its own addresses. The ones of outside, only with STUN servers */
export async function openPeer(stunUrls: string[]): Promise<IPeer> {
    const peer = new RTCPeerConnection({ iceServers: stunUrls.length ? [{ urls: stunUrls }] : [] });

    try {
        const channel = peer.createDataChannel('parts');

        await peer.setLocalDescription();
        await once(peer, 'icegatheringstatechange', GATHERING_TIMEOUT, () => peer.iceGatheringState === 'complete');

        return { peer, channel };
    } catch (error) {
        peer.close();
        throw error;
    }
}
