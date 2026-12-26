export interface IPartRequest {
    token: string;
    part: number;
    /** Called with the bytes that have just passed */
    onBytes(bytes: number): void;
}

/** A way to the transfer service. One part at a time */
export interface IConnection {
    get(request: IPartRequest, length: number): Promise<Uint8Array<ArrayBuffer>>;
    put(request: IPartRequest, data: Uint8Array<ArrayBuffer>): Promise<void>;
    /** Milliseconds a message takes to go and come back, if it is known */
    roundTrip(): Promise<number | undefined>;
    close(): void;
}
