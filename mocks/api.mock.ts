import { Mock } from 'vitest';

import { Me, VitralApiClient } from '@package';

type Mocked<T> = { [key in keyof T]: T[key] extends (...args: infer A) => infer R ? Mock<(...args: A) => R> : Mocked<T[key]> };

const no = () => vi.fn().mockRejectedValue(new Error('Not prepared'));

/** Client of the API where every call can be prepared */
export function getApi() {
    return {
        healthCheck: no(),
        onBehalfOf: no(),
        me: no(),
        updateMe: no(),
        files: { list: no(), search: no(), update: no(), delete: no(), download: no(), removeLocation: no() },
        trash: { add: no(), restore: no(), empty: no() },
        tags: { list: no(), create: no(), update: no(), delete: no(), deleteMany: no() },
        folders: { list: no(), create: no(), update: no(), delete: no() },
        uploads: { list: no(), known: vi.fn().mockResolvedValue([]), create: no(), get: no(), complete: no(), cancel: no() },
        connections: { settings: no(), connect: no(), node: no() },
        shares: {
            list: vi.fn().mockResolvedValue([]),
            check: no(),
            create: no(),
            update: no(),
            close: no(),
            files: no(),
            changes: no(),
            updateFiles: no(),
        },
        shared: { open: no(), download: no(), downloads: no(), connect: no(), claim: no(), claimStatus: no() },
        installers: vi.fn().mockResolvedValue([]),
        admin: {
            people: no(),
            setLimits: no(),
            permissions: vi.fn().mockResolvedValue([]),
            closeLinksOf: no(),
            storage: no(),
            setStorage: no(),
            access: no(),
            refreshAccess: no(),
            updateProfile: no(),
            links: vi.fn().mockResolvedValue([]),
            closeLink: no(),
            activity: vi.fn().mockResolvedValue({ items: [] }),
            claims: vi.fn().mockResolvedValue([]),
            decideClaim: no(),
            unblockClaim: no(),
        },
    } as unknown as Mocked<Pick<VitralApiClient, keyof VitralApiClient>>;
}

export const ADA_ME: Me = {
    id: 'ada',
    name: 'Ada',
    email: 'ada@example.com',
    permissions: [
        'use',
        'configure',
        'members',
        'uploads:manage',
        'sharing:manage',
        'people:view',
        'people:manage',
        'storage:view',
        'storage:manage',
        'links:view',
        'links:manage',
        'claims:view',
        'claims:manage',
        'activity:view',
    ],
    quota: { limit: 20_000_000_000, used: 5_000_000_000 },
    authUrl: 'http://bia',
    removeLocation: false,
    limits: { maxFile: null, maxLinks: null },
};
