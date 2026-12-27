/** Whoever comes with a link has no account: all of them are the link */
export const guestOf = (share: string) => `link:${share}`;
export const isGuest = (user: string) => user.startsWith('link:');

/**
 * Somebody of another application, by whatever name it gives. The name can not have a colon, so two of them are never
 * the same
 */
export const visitorOf = (application: string, person = '') => `app:${application}:${person}`;
export const isVisitor = (user: string) => user.startsWith('app:');

/**
 * What the API and the transfer service say to each other. The service opens the connection and nobody can connect to it:
 * it listens to `GET /offers` (server-sent events) and answers with other requests
 */
export interface IOffer {
    id: string;
    /** Who is behind the browser: the identity of Ory, `guestOf` or `visitorOf` */
    user: string;
    sdp: string;
    stunUrls: string[];
}

/** `POST /answers/:id` */
export interface IOfferAnswer {
    /** Without it, the service could not take the connection */
    sdp?: string;
}

/** `PUT /node`: where the service of the app is. It says it every 10 seconds, and it is written in `native/` */
export interface INode {
    /** Its public key: nobody can pretend to be it */
    id: string;
    /** The one that puts both sides in contact */
    relay?: string;
    addresses: string[];
    /** The ones to use. None: the public ones of iroh */
    relays: string[];
}

/** Without hearing from it for this long, it is not there */
export const NODE_LIFE = 35_000;

/** `POST /uploads/:id/parts` */
export interface IStoredPart {
    number: number;
    blob: string;
    size: number;
    sha256: string;
}

/** Its answer. `false`: it was already there, and the blob can be deleted */
export interface IStoredPartAnswer {
    needed: boolean;
}

/** How often the API says it is still there */
export const HEARTBEAT = 15_000;
