import createClient, { type Client } from 'openapi-fetch';

import type { paths } from '../../openapi/specification';

import type { IVitralApiClientOptions } from '../interfaces/vitral-api-client-options.interface';
import type { Access } from '../types/access.type';
import type { ConnectionSettings } from '../types/connection-settings.type';
import type { Download } from '../types/download.type';
import type { FilePage } from '../types/file-page.type';
import type { HealthCheck } from '../types/health-check.type';
import type { Me } from '../types/me.type';
import type { Person } from '../types/person.type';
import type { Storage } from '../types/storage.type';
import type { StorageUpdate } from '../types/storage-update.type';
import type { UploadCreate } from '../types/upload-create.type';
import type { Upload } from '../types/upload.type';
import type { VitralFile } from '../types/vitral-file.type';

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

    public me(): Promise<Me> {
        return this.answer(this.client.GET('/api/me'));
    }

    public readonly files = {
        list: (query: { after?: string; limit?: number } = {}): Promise<FilePage> =>
            this.answer(this.client.GET('/api/files', { params: { query } })),
        delete: (id: string): Promise<void> =>
            this.answer(this.client.DELETE('/api/files/{id}', { params: { path: { id } } })),
        /** Permission to ask the transfer service for its parts */
        download: (id: string): Promise<Download> =>
            this.answer(this.client.POST('/api/files/{id}/download', { params: { path: { id } } })),
    };

    public readonly uploads = {
        list: (): Promise<Upload[]> => this.answer(this.client.GET('/api/uploads')),
        create: (body: UploadCreate): Promise<Upload> => this.answer(this.client.POST('/api/uploads', { body })),
        get: (id: string): Promise<Upload> =>
            this.answer(this.client.GET('/api/uploads/{id}', { params: { path: { id } } })),
        complete: (id: string): Promise<VitralFile> =>
            this.answer(this.client.POST('/api/uploads/{id}/complete', { params: { path: { id } } })),
        cancel: (id: string): Promise<void> =>
            this.answer(this.client.DELETE('/api/uploads/{id}', { params: { path: { id } } })),
    };

    public readonly connections = {
        settings: (): Promise<ConnectionSettings> => this.answer(this.client.GET('/api/connections')),
        /** Gives an offer of WebRTC and takes the answer */
        connect: (sdp: string): Promise<{ sdp: string }> =>
            this.answer(this.client.POST('/api/connections', { body: { sdp } })),
    };

    /** Needs the permission `configure` */
    public readonly admin = {
        people: (): Promise<Person[]> => this.answer(this.client.GET('/api/admin/people')),
        /** `null`: the default one */
        setQuota: (id: string, quota: number | null): Promise<void> =>
            this.answer(this.client.PUT('/api/admin/people/{id}/quota', { params: { path: { id } }, body: { quota } })),
        storage: (): Promise<Storage> => this.answer(this.client.GET('/api/admin/storage')),
        setStorage: (body: StorageUpdate): Promise<void> =>
            this.answer(this.client.PUT('/api/admin/storage', { body })),
        access: (): Promise<Access> => this.answer(this.client.GET('/api/admin/access')),
    };

    private async answer<T>(call: Promise<{ data?: T; error?: unknown; response: Response }>): Promise<T> {
        const { data, error, response } = await call;

        if (!response.ok) {
            const { code, reason } = (error || {}) as { code?: string; reason?: string };

            throw new VitralApiError(response.status, reason, code);
        }

        return data as T;
    }
}
