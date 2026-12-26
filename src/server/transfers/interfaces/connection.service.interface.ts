import { IOffer } from '../../../transfer/protocol/link.type';

export interface IConnectionService {
    /** There is a transfer service listening */
    readonly available: boolean;
    /** A transfer service has connected. Returns how to say that it left */
    attach(send: (offer: IOffer) => void): () => void;
    /** Passes the offer of a browser, and waits for the answer */
    connect(user: string, sdp: string): Promise<string>;
    /** What the transfer service said */
    answer(id: string, sdp?: string): void;
}
