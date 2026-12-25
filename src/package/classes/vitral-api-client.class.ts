import createClient, { type Client } from 'openapi-fetch';

import type { paths } from '../../openapi/specification';

import type { IVitralApiClientOptions } from '../interfaces/vitral-api-client-options.interface';
import type { HealthCheck } from '../types/health-check.type';

import { VitralApiError } from './vitral-api-error.class';

/** Client of the API of Vitral. Calls that are not successful are rejected with a `VitralApiError` */
export class VitralApiClient {
    private readonly client: Client<paths>;

    constructor(baseUrl: string, { cookie }: IVitralApiClientOptions = {}) {
        this.client = createClient<paths>({
            baseUrl,
            credentials: 'include',
            headers: cookie ? { cookie } : {},
        });
    }

    public healthCheck(): Promise<HealthCheck> {
        return this.answer(this.client.GET('/health-check'));
    }

    private async answer<T>(call: Promise<{ data?: T; error?: unknown; response: Response }>): Promise<T> {
        const { data, error, response } = await call;

        if (!response.ok) {
            throw new VitralApiError(response.status, (error as { reason?: string } | undefined)?.reason);
        }

        return data as T;
    }
}
