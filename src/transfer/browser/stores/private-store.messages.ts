export type PrivateStoreRequest =
    | { action: 'open'; folder: string; name: string; size: number; again: boolean }
    | { action: 'write'; offset: number; data: Uint8Array<ArrayBuffer> }
    | { action: 'close' };

export interface PrivateStoreAnswer {
    id: number;
    error?: { name: string; message: string };
}
