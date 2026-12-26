import { INode, IOffer } from '../../../transfer/protocol/link.type';

/** How the app connects */
export interface INodeAccess extends INode {
    ticket: string;
}

export interface IConnectionService {
    /** There is a transfer service listening */
    readonly available: boolean;
    /** A transfer service has connected. Returns how to say that it left */
    attach(send: (offer: IOffer) => void): () => void;
    /** Passes the offer of a browser, and waits for the answer */
    connect(user: string, sdp: string): Promise<string>;
    /** What the transfer service said */
    answer(id: string, sdp?: string): void;
    /** The transfer service of the app says where it is */
    announce(node: INode): void;
    /** Where it is, with a permission that is only of use in that device */
    access(user: string, endpoint: string): INodeAccess;
}
