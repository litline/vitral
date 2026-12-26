/**
 * What the API and the transfer service say to each other. The service opens the connection and nobody can connect to it:
 * it listens to `GET /offers` (server-sent events) and answers with other requests
 */
export interface IOffer {
    id: string;
    /** Who is behind the browser */
    user: string;
    sdp: string;
    stunUrls: string[];
}

/** `POST /answers/:id` */
export interface IOfferAnswer {
    /** Without it, the service could not take the connection */
    sdp?: string;
}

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
