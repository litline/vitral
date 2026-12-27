import createClient, { type Client } from 'openapi-fetch';

import type { operations, paths } from '../../openapi/specification';

import type { IVitralApiClientOptions } from '../interfaces/vitral-api-client-options.interface';
import type { Access } from '../types/access.type';
import type { ConnectionSettings } from '../types/connection-settings.type';
import type { NodeAccess } from '../types/node-access.type';
import type { Download } from '../types/download.type';
import type { FilePage } from '../types/file-page.type';
import type { FilesUpdate } from '../types/files-update.type';
import type { Folder } from '../types/folder.type';
import type { FolderCreate } from '../types/folder-create.type';
import type { FolderUpdate } from '../types/folder-update.type';
import type { HealthCheck } from '../types/health-check.type';
import type { Installer } from '../types/installer.type';
import type { Library } from '../types/library.type';
import type { Me } from '../types/me.type';
import type { MeUpdate } from '../types/me-update.type';
import type { Person } from '../types/person.type';
import type { Storage } from '../types/storage.type';
import type { StorageUpdate } from '../types/storage-update.type';
import type { Tag } from '../types/tag.type';
import type { TagCreate } from '../types/tag-create.type';
import type { TagUpdate } from '../types/tag-update.type';
import type { Upload } from '../types/upload.type';
import type { UploadCreate } from '../types/upload-create.type';
import type { UploadsKnown } from '../types/uploads-known.type';
import type { VitralFile } from '../types/vitral-file.type';

import { VitralApiError } from './vitral-api-error.class';

export type FilesQuery = NonNullable<operations['getFiles']['parameters']['query']>;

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

    public updateMe(body: MeUpdate): Promise<void> {
        return this.answer(this.client.PATCH('/api/me', { body }));
    }

    public readonly files = {
        list: (query: FilesQuery = {}): Promise<FilePage> =>
            this.answer(this.client.GET('/api/files', { params: { query } })),
        /** They are left prepared, also without any other change. They can be uploads that have not finished */
        update: (body: FilesUpdate): Promise<void> => this.answer(this.client.PATCH('/api/files', { body })),
        /** For ever, and only from the trash */
        delete: (id: string): Promise<void> =>
            this.answer(this.client.DELETE('/api/files/{id}', { params: { path: { id } } })),
        /** Permission to ask the transfer service for its parts */
        download: (id: string): Promise<Download> =>
            this.answer(this.client.POST('/api/files/{id}/download', { params: { path: { id } } })),
        /** For ever: the file no longer says where it was made */
        removeLocation: (id: string): Promise<void> =>
            this.answer(this.client.DELETE('/api/files/{id}/location', { params: { path: { id } } })),
    };

    public readonly trash = {
        add: (ids: string[]): Promise<void> => this.answer(this.client.POST('/api/trash', { body: { ids } })),
        restore: (ids: string[]): Promise<void> =>
            this.answer(this.client.POST('/api/trash/restore', { body: { ids } })),
        /** For ever */
        empty: (): Promise<void> => this.answer(this.client.DELETE('/api/trash')),
    };

    public readonly tags = {
        list: (): Promise<Tag[]> => this.answer(this.client.GET('/api/tags')),
        create: (body: TagCreate): Promise<Tag> => this.answer(this.client.POST('/api/tags', { body })),
        update: (id: number, body: TagUpdate): Promise<void> =>
            this.answer(this.client.PATCH('/api/tags/{id}', { params: { path: { id } }, body })),
        delete: (id: number): Promise<void> =>
            this.answer(this.client.DELETE('/api/tags/{id}', { params: { path: { id } } })),
    };

    public readonly folders = {
        list: (): Promise<Library> => this.answer(this.client.GET('/api/folders')),
        create: (body: FolderCreate): Promise<Folder> => this.answer(this.client.POST('/api/folders', { body })),
        update: (id: string, body: FolderUpdate): Promise<void> =>
            this.answer(this.client.PATCH('/api/folders/{id}', { params: { path: { id } }, body })),
        /** Also its subfolders. The files stay */
        delete: (id: string): Promise<void> =>
            this.answer(this.client.DELETE('/api/folders/{id}', { params: { path: { id } } })),
    };

    public readonly uploads = {
        list: (): Promise<Upload[]> => this.answer(this.client.GET('/api/uploads')),
        /** Positions of the ones that are already in Vitral. At most 100 each time */
        known: (files: UploadsKnown['files']): Promise<number[]> =>
            this.answer(this.client.POST('/api/uploads/known', { body: { files } })).then(({ known }) => known),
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
        /** For the app. `endpoint` is the public key of this device */
        node: (endpoint: string): Promise<NodeAccess> =>
            this.answer(this.client.POST('/api/connections/node', { body: { endpoint } })),
    };

    /** The app, for whoever wants to install it. Also without a session */
    public installers(): Promise<Installer[]> {
        return this.answer(this.client.GET('/api/installers'));
    }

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
