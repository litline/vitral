import { VitralApiClient } from '@package';

/** Client of the API where every call can be prepared */
export function getApi() {
    return { healthCheck: vi.fn<VitralApiClient['healthCheck']>().mockRejectedValue(new Error('Not prepared')) };
}
