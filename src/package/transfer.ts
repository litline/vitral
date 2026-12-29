/**
 * To move files between a browser and the transfer service, in parts and directly. Only for browsers. The permissions
 * come from `files.download`, `uploads.create` and `connections`
 */
export type { IConnection, IPartRequest } from '../transfer/browser/connection.interface';
export { Doors } from '../transfer/browser/doors.class';
export {
    ConnectionBlockedError,
    ConnectionLostError,
    PartError,
    toFailure,
    type TransferFailure,
} from '../transfer/browser/errors';
export { Pace } from '../transfer/browser/pace.class';
export {
    type IPartJob,
    type IPartQueueOptions,
    PartQueue,
    type QueueState,
} from '../transfer/browser/part-queue.class';
export type { IPickedFile } from '../transfer/browser/picker/picked-file.interface';
export { RtcConnection } from '../transfer/browser/rtc-connection.class';
export { type ITransferView, Transfer, type TransferStatus } from '../transfer/browser/transfer.class';
export {
    type IUploadApi,
    type IUploadPlan,
    type IUploadSource,
    UploadTransfer,
} from '../transfer/browser/upload-transfer.class';
export { PART_SIZE, partCount, partLength } from '../transfer/protocol/parts.function';
