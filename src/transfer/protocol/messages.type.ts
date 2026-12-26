/**
 * What goes through a data channel. A connection moves one part at a time: a request, the bytes in binary messages of
 * `FRAME_SIZE`, and an answer. Several parts at once are several connections
 */
export type TransferRequest =
    /** Answered with the bytes and `sent` */
    | { type: 'get'; id: number; token: string; part: number }
    /** Followed by the bytes. Answered with `stored` */
    | { type: 'put'; id: number; token: string; part: number; sha256: string };

export type TransferAnswer =
    | { type: 'sent'; id: number; sha256: string }
    | { type: 'stored'; id: number }
    | { type: 'error'; id: number; code: TransferErrorCode };

export type TransferErrorCode =
    /** The token is wrong or old: another one is needed */
    | 'FORBIDDEN'
    /** The file or the upload does not exist anymore */
    | 'NOT_FOUND'
    /** What arrived is not what was sent */
    | 'CORRUPT'
    /** It makes no sense: a part that does not exist... */
    | 'BAD_REQUEST'
    | 'NO_SPACE'
    /** Something behind does not answer. It can be tried again */
    | 'UNAVAILABLE';
