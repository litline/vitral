import createClient, { type Client } from 'openapi-fetch';

import type { operations, paths } from '../../openapi/specification';

import type { IVitralApiClientOptions } from '../interfaces/vitral-api-client-options.interface';
import type { Access } from '../types/access.type';
import type { ActivityPage } from '../types/activity-page.type';
import type { AdminLink } from '../types/admin-link.type';
import type { Claim } from '../types/claim.type';
import type { ClaimCreate } from '../types/claim-create.type';
import type { ClaimDecision } from '../types/claim-decision.type';
import type { ClaimReceipt } from '../types/claim-receipt.type';
import type { ClaimStatus } from '../types/claim-status.type';
import type { ConnectionSettings } from '../types/connection-settings.type';
import type { NodeAccess } from '../types/node-access.type';
import type { Download } from '../types/download.type';
import type { FilePage } from '../types/file-page.type';
import type { FilesSearch } from '../types/files-search.type';
import type { FilesUpdate } from '../types/files-update.type';
import type { Folder } from '../types/folder.type';
import type { FolderCreate } from '../types/folder-create.type';
import type { FolderUpdate } from '../types/folder-update.type';
import type { HealthCheck } from '../types/health-check.type';
import type { Installer } from '../types/installer.type';
import type { Library } from '../types/library.type';
import type { Limits } from '../types/limits.type';
import type { Me } from '../types/me.type';
import type { MeUpdate } from '../types/me-update.type';
import type { Permission } from '../types/permission.type';
import type { Person } from '../types/person.type';
import type { ProfileUpdate } from '../types/profile-update.type';
import type { Quota } from '../types/quota.type';
import type { Share } from '../types/share.type';
import type { ShareChanges } from '../types/share-changes.type';
import type { ShareCheck } from '../types/share-check.type';
import type { ShareCreate } from '../types/share-create.type';
import type { ShareFile } from '../types/share-file.type';
import type { ShareFilesUpdate } from '../types/share-files-update.type';
import type { ShareTarget } from '../types/share-target.type';
import type { ShareUpdate } from '../types/share-update.type';
import type { Shared } from '../types/shared.type';
import type { SharedDownload } from '../types/shared-download.type';
import type { SharedDownloads } from '../types/shared-downloads.type';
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

    constructor(
        private readonly baseUrl: string,
        private readonly options: IVitralApiClientOptions = {},
        person?: string,
    ) {
        const { cookie, token } = options;

        this.client = createClient<paths>({
            baseUrl,
            credentials: 'include',
            headers: { ...(cookie && { cookie }), ...(person !== undefined && { 'On-Behalf-Of': person }) },
        });

        if (token) {
            this.client.use({
                onRequest: async ({ request }) => {
                    request.headers.set('Authorization', `Bearer ${await token()}`);

                    return request;
                },
            });
        }
    }

    /**
     * For an application: the same client, asking for someone. Its connections, downloads and uploads are only of use
     * together. Any name without personal data, of letters, numbers, `-` and `_`
     */
    public onBehalfOf(person: string): VitralApiClient {
        return new VitralApiClient(this.baseUrl, this.options, person);
    }

    public healthCheck(): Promise<HealthCheck> {
        return this.answer(this.client.GET('/health-check'));
    }

    public me(): Promise<Me> {
        return this.answer(this.client.GET('/api/me'));
    }

    /** Also for applications: what they can keep, what they keep and what still fits */
    public quota(): Promise<Quota> {
        return this.answer(this.client.GET('/api/quota'));
    }

    public updateMe(body: MeUpdate): Promise<void> {
        return this.answer(this.client.PATCH('/api/me', { body }));
    }

    public readonly files = {
        list: (query: FilesQuery = {}): Promise<FilePage> =>
            this.answer(this.client.GET('/api/files', { params: { query } })),
        /** With a rule that does not have to be of any folder. It can name the ones there are */
        search: (body: FilesSearch): Promise<FilePage> => this.answer(this.client.POST('/api/files/search', { body })),
        /** They are left prepared, also without any other change. They can be uploads that have not finished */
        update: (body: FilesUpdate): Promise<void> => this.answer(this.client.PATCH('/api/files', { body })),
        /** For ever, and only from the trash */
        delete: (id: string): Promise<void> =>
            this.answer(this.client.DELETE('/api/files/{id}', { params: { path: { id } } })),
        /** Permission to ask the transfer service for its parts. They are of 16 MiB, unless it is said */
        download: (id: string, partSize?: number): Promise<Download> =>
            this.answer(
                this.client.POST('/api/files/{id}/download', { params: { path: { id }, query: { partSize } } }),
            ),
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
        /** All of them or, when a folder needs one, none. At most 1000 each time */
        deleteMany: (ids: number[]): Promise<void> =>
            this.answer(this.client.POST('/api/tags/delete', { body: { ids } })),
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

    /** Links of the user */
    public readonly shares = {
        /** With a file, only the ones that open and have it */
        list: (file?: string): Promise<Share[]> =>
            this.answer(this.client.GET('/api/shares', { params: { query: { file } } })),
        /** What would be shared, before doing it */
        check: (body: ShareTarget): Promise<ShareCheck> => this.answer(this.client.POST('/api/shares/check', { body })),
        create: (body: ShareCreate): Promise<Share> => this.answer(this.client.POST('/api/shares', { body })),
        update: (id: string, body: ShareUpdate): Promise<void> =>
            this.answer(this.client.PATCH('/api/shares/{id}', { params: { path: { id } }, body })),
        /** For ever */
        close: (id: string): Promise<void> =>
            this.answer(this.client.DELETE('/api/shares/{id}', { params: { path: { id } } })),
        files: (id: string): Promise<ShareFile[]> =>
            this.answer(this.client.GET('/api/shares/{id}/files', { params: { path: { id } } })),
        /** How its folder has changed since it was created */
        changes: (id: string): Promise<ShareChanges> =>
            this.answer(this.client.GET('/api/shares/{id}/changes', { params: { path: { id } } })),
        updateFiles: (id: string, body: ShareFilesUpdate): Promise<void> =>
            this.answer(this.client.PATCH('/api/shares/{id}/files', { params: { path: { id } }, body })),
    };

    /** For whoever has a link. Without a session */
    public readonly shared = {
        /** With the pass of before, it is the same visit */
        open: (id: string, body: { secret: string; password?: string; pass?: string }): Promise<Shared> =>
            this.answer(this.client.POST('/api/shared/{id}/open', { params: { path: { id } }, body })),
        download: (id: string, fileId: string, pass: string): Promise<SharedDownload> =>
            this.answer(
                this.client.POST('/api/shared/{id}/files/{fileId}/download', {
                    params: { path: { id, fileId } },
                    body: { pass },
                }),
            ),
        /** A hundred files at most. It fails when one of them is not there anymore */
        downloads: (id: string, body: { pass: string; fileIds: string[] }): Promise<SharedDownloads> =>
            this.answer(this.client.POST('/api/shared/{id}/downloads', { params: { path: { id } }, body })),
        connect: (id: string, body: { pass: string; sdp: string }): Promise<{ sdp: string }> =>
            this.answer(this.client.POST('/api/shared/{id}/connections', { params: { path: { id } }, body })),
        claim: (id: string, body: ClaimCreate): Promise<ClaimReceipt> =>
            this.answer(this.client.POST('/api/shared/{id}/claims', { params: { path: { id } }, body })),
        claimStatus: (id: string, key: string): Promise<ClaimStatus> =>
            this.answer(this.client.POST('/api/claims/{id}', { params: { path: { id } }, body: { key } })),
    };

    /** The app, for whoever wants to install it. Also without a session */
    public installers(): Promise<Installer[]> {
        return this.answer(this.client.GET('/api/installers'));
    }

    /** Needs the permission `configure` */
    public readonly admin = {
        people: (): Promise<Person[]> => this.answer(this.client.GET('/api/admin/people')),
        setLimits: (id: string, body: Limits): Promise<void> =>
            this.answer(this.client.PUT('/api/admin/people/{id}/limits', { params: { path: { id } }, body })),
        /** What someone can do, whoever gave it */
        permissions: (id: string): Promise<Permission[]> =>
            this.answer(this.client.GET('/api/admin/people/{id}/permissions', { params: { path: { id } } })),
        /** Every link of someone, for ever */
        closeLinksOf: (id: string, reason?: string): Promise<void> =>
            this.answer(
                this.client.POST('/api/admin/people/{id}/links', { params: { path: { id } }, body: { reason } }),
            ),
        storage: (): Promise<Storage> => this.answer(this.client.GET('/api/admin/storage')),
        setStorage: (body: StorageUpdate): Promise<void> =>
            this.answer(this.client.PUT('/api/admin/storage', { body })),
        access: (): Promise<Access> => this.answer(this.client.GET('/api/admin/access')),
        /** After changing something in Bia: it is read again, and it stays written who did it */
        refreshAccess: (): Promise<Access> => this.answer(this.client.POST('/api/admin/access')),
        /** What a profile gives is changed in Bia */
        updateProfile: (name: string, body: ProfileUpdate): Promise<void> =>
            this.answer(this.client.PUT('/api/admin/profiles/{name}', { params: { path: { name } }, body })),
        links: (): Promise<AdminLink[]> => this.answer(this.client.GET('/api/admin/links')),
        closeLink: (id: string, reason?: string): Promise<void> =>
            this.answer(
                this.client.POST('/api/admin/links/{id}/close', { params: { path: { id } }, body: { reason } }),
            ),
        activity: (before?: number): Promise<ActivityPage> =>
            this.answer(this.client.GET('/api/admin/activity', { params: { query: { before } } })),
        claims: (): Promise<Claim[]> => this.answer(this.client.GET('/api/admin/claims')),
        decideClaim: (id: string, body: ClaimDecision): Promise<void> =>
            this.answer(this.client.POST('/api/admin/claims/{id}/decision', { params: { path: { id } }, body })),
        /** Its files can be shared again */
        unblockClaim: (id: string): Promise<void> =>
            this.answer(this.client.DELETE('/api/admin/claims/{id}/block', { params: { path: { id } } })),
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
