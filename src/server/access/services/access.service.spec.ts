import { AccessService } from './access.service';

const reply = (body: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status }));

type Tuple = { namespace: string; object: string; relation: string; subject_id?: string; subject_set?: object };

/** `Resource:vitral/links#editors_role@Role:vitral/friends`, or with an id after the @ */
const tuple = (text: string): Tuple => {
    const [, namespace, object, relation, subject] = /^(\w+):(.+)#(.+)@(.+)$/.exec(text)!;
    const [name, id] = subject.split(':');

    return {
        namespace,
        object,
        relation,
        ...(id ? { subject_set: { namespace: name, object: id, relation: '' } } : { subject_id: subject }),
    };
};

describe('AccessService', () => {
    const fetchMock = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>();
    const query = vi.fn();
    let service: AccessService;

    /** Keto with these tuples, one per page, that allows `<object> <relation>` to everybody */
    const keto = (allowed: string[], tuples: string[] = []) =>
        fetchMock.mockImplementation((url, init) => {
            const { pathname, searchParams } = new URL(url);

            if (pathname.endsWith('/batch/check')) {
                const { tuples: asked } = JSON.parse(init!.body as string) as { tuples: Tuple[] };
                expect(asked.length).toBeLessThanOrEqual(10);

                return reply({
                    results: asked.map(({ object, relation }) => ({
                        allowed: allowed.includes(`${object} ${relation}`),
                    })),
                });
            }

            const page = Number(searchParams.get('page_token') ?? 0);
            searchParams.delete('page_token');
            const found = tuples
                .map(tuple)
                .filter((one) =>
                    [...searchParams].every(([name, value]) => {
                        const [field, part] = name.split('.') as [keyof Tuple, string?];

                        return (part ? (one[field] as Record<string, string>)?.[part] : one[field]) === value;
                    }),
                );

            return reply({
                relation_tuples: found.slice(page, page + 1),
                next_page_token: page + 1 < found.length ? `${page + 1}` : '',
            });
        });
    const can = async (...allowed: string[]) => {
        service.forget();
        keto(allowed);

        return [...(await service.permissions('ada'))].sort();
    };

    beforeEach(() => {
        vi.stubGlobal('fetch', fetchMock);
        vi.useFakeTimers();
        service = new AccessService({ ketoReadUrl: 'http://keto', ketoApplication: 'vitral' }, { query });
        query.mockResolvedValue([]);
    });
    afterEach(() => {
        vi.unstubAllGlobals();
        vi.useRealTimers();
    });

    it('should ask Keto for each part', async () => {
        await expect(can('vitral use', 'vitral/uploads update', 'vitral/links read')).resolves.toStrictEqual([
            'links:view',
            'uploads:manage',
            'use',
        ]);
        await expect(can('vitral use', 'vitral manageMembers')).resolves.toStrictEqual([
            'members',
            'people:view',
            'use',
        ]);
    });

    it('should give nothing without the door, and everything to who administrates', async () => {
        await expect(can('vitral/uploads update', 'vitral manageMembers')).resolves.toStrictEqual([]);

        const everything = await can('vitral configure');
        expect(everything).toHaveLength(14);
        expect(everything).toContain('claims:manage');
    });

    it('should remember the answer for a moment, or until it is told to forget', async () => {
        await can('vitral use');
        const calls = fetchMock.mock.calls.length;
        await service.permissions('ada');
        await service.profiles('ada');
        expect(fetchMock).toHaveBeenCalledTimes(calls);

        keto([]);
        vi.advanceTimersByTime(29_000);
        await service.permissions('bob');
        await expect(service.permissions('ada')).resolves.toSatisfy((all: Set<string>) => all.has('use'));
        vi.advanceTimersByTime(2_000);
        await expect(service.permissions('ada')).resolves.toStrictEqual(new Set());

        keto(['vitral use']);
        service.forget();
        await expect(service.permissions('ada')).resolves.toSatisfy((all: Set<string>) => all.has('use'));
    });

    it('should let nobody in when Keto does not answer, and try again with the next one', async () => {
        fetchMock.mockRejectedValue(new TypeError('fetch failed'));
        await expect(service.permissions('ada')).rejects.toMatchObject({ status: 503 });

        fetchMock.mockImplementation(() => reply({}, 500));
        await expect(service.permissions('ada')).rejects.toMatchObject({ status: 503 });

        keto(['vitral use']);
        await expect(service.permissions('ada')).resolves.toSatisfy((all: Set<string>) => all.has('use'));
    });

    it('should know the profiles of someone, and not the ones of another application', async () => {
        keto(
            [],
            [
                'Role:vitral/user#members_user@ada',
                'Role:vitral/user#members_user@ada',
                'Role:vitral/friends#members_user@ada',
                'Role:bia/admin#members_user@ada',
                'Role:vitral-user#members_user@ada',
                'Role:vitral/user#members_user@bob',
            ],
        );

        await expect(service.profiles('ada')).resolves.toStrictEqual(['user', 'friends']);
    });

    it('should return what each profile gives and who has it, and what is given without one', async () => {
        keto(
            [],
            [
                'Application:vitral#app.use@Role:vitral/user',
                'Resource:vitral/uploads#editors_role@Role:vitral/user',
                // It is of no use there: seeing the uploads of others does not exist
                'Resource:vitral/uploads#viewers_role@Role:vitral/ghost',
                'Application:vitral#app.audit@Role:vitral/ghost',
                'Resource:vitral/claims#viewers_role@Role:vitral/friends',
                'Resource:vitral/links#owners_role@Role:vitral/friends',
                'Application:vitral#app.configure@Role:vitral-admin',
                'Resource:vitral/storage#viewers_user@eve',
                'Role:vitral/user#members_user@ada',
                'Role:vitral/user#members_user@ada',
                'Role:vitral/user#members_group@Group:family',
                'Role:vitral/user#members_role@Role:vitral/friends',
                'Role:vitral/user#members_user@ServiceAccount:surco',
            ],
        );

        await expect(service.state()).resolves.toStrictEqual({
            application: 'vitral',
            profiles: [
                { name: 'friends', permissions: ['links:view', 'links:manage', 'claims:view'], members: [] },
                {
                    name: 'user',
                    permissions: ['use', 'uploads:manage'],
                    members: [
                        { id: 'ada', kind: 'user' },
                        { id: 'family', kind: 'group' },
                        { id: 'vitral/friends', kind: 'role' },
                        { id: 'surco', kind: 'application' },
                    ],
                },
            ],
            others: [
                { subject: 'Role:vitral-admin', permissions: ['configure'] },
                { subject: 'eve', permissions: ['storage:view'] },
            ],
        });
    });

    it('should ask for another application by its client, also with the owner of its files', async () => {
        const tuples = ['Role:vitral/no-links#members_user@ServiceAccount:surco', 'Role:vitral/user#members_user@surco'];
        keto(['vitral use'], tuples);
        query.mockImplementation(async (_sql, [id]) => (id === 'owner' ? [{ id: 'surco' }] : []));

        for (const who of ['ServiceAccount:surco', 'owner']) {
            await expect(service.permissions(who)).resolves.toStrictEqual(new Set(['use']));
            await expect(service.profiles(who)).resolves.toStrictEqual(['no-links']);
        }

        const asked = fetchMock.mock.calls.flatMap(([url, init]) =>
            url.includes('/batch/check') ? (JSON.parse(init!.body as string) as { tuples: Tuple[] }).tuples : [],
        );
        const subject_set = { namespace: 'ServiceAccount', object: 'surco', relation: '' };
        expect(asked.every((one) => !one.subject_id && !!one.subject_set)).toBe(true);
        expect(asked[0]).toMatchObject({ subject_set });
    });

    it('should be empty when nobody has written anything yet', async () => {
        fetchMock.mockImplementation(() => reply({}, 404));

        await expect(service.state()).resolves.toMatchObject({ profiles: [], others: [] });
        await expect(service.permissions('ada')).resolves.toStrictEqual(new Set());
    });
});
