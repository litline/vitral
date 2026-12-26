import { AccessService } from './access.service';

const reply = (body: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status }));

describe('AccessService', () => {
    const fetchMock = vi.fn<(url: string) => Promise<Response>>();
    let service: AccessService;

    /** Answers of Keto, by a piece of the address */
    const keto = (answers: Record<string, unknown>) =>
        fetchMock.mockImplementation((url) => {
            const found = Object.entries(answers).find(([piece]) => url.includes(piece));

            return reply(found?.[1] ?? {});
        });

    beforeEach(() => {
        vi.stubGlobal('fetch', fetchMock);
        vi.useFakeTimers();
        service = new AccessService({ ketoReadUrl: 'http://keto', ketoApplication: 'vitral' });
    });
    afterEach(() => {
        vi.unstubAllGlobals();
        vi.useRealTimers();
    });

    it.each([
        [false, false, { use: false, configure: false }],
        [true, false, { use: true, configure: false }],
        [false, true, { use: true, configure: true }],
    ])('should ask Keto: use %s, configure %s', async (use, configure, expected) => {
        keto({ 'relation=use': { allowed: use }, 'relation=configure': { allowed: configure } });

        await expect(service.permissions('ada')).resolves.toStrictEqual(expected);
        expect(fetchMock.mock.calls[0][0]).toBe(
            'http://keto/relation-tuples/check/openapi?namespace=Application&object=vitral&relation=use&subject_id=ada',
        );
    });

    it('should remember the answer for a moment', async () => {
        keto({ check: { allowed: true } });
        await service.permissions('ada');
        await service.permissions('ada');
        expect(fetchMock).toHaveBeenCalledTimes(2);

        await service.permissions('bob');
        vi.advanceTimersByTime(31_000);
        await service.permissions('ada');
        expect(fetchMock).toHaveBeenCalledTimes(6);
    });

    it('should let nobody in when Keto does not answer, and try again with the next one', async () => {
        fetchMock.mockRejectedValue(new TypeError('fetch failed'));
        await expect(service.permissions('ada')).rejects.toMatchObject({ status: 503 });

        fetchMock.mockImplementation(() => reply({}, 500));
        await expect(service.permissions('ada')).rejects.toMatchObject({ status: 503 });

        keto({ check: { allowed: true } });
        await expect(service.permissions('ada')).resolves.toMatchObject({ use: true });
    });

    it('should return the roles of each permission and who has them', async () => {
        const role = (object: string) => ({ subject_set: { namespace: 'Role', object, relation: '' } });
        keto({
            'relation=app.use': { relation_tuples: [role('vitral-user'), role('vitral-user')] },
            'relation=app.configure': { relation_tuples: [role('vitral-admin')] },
            'page_token=2': {
                relation_tuples: [{ subject_set: { namespace: 'Group', object: 'family', relation: '' } }],
            },
            'object=vitral-user': {
                relation_tuples: [{ subject_id: 'ada' }, { subject_id: 'ada' }, { subject_id: 'eve' }],
                next_page_token: '2',
            },
            'object=vitral-admin': { relation_tuples: [role('admins')] },
        });

        await expect(service.get(new Map([['ada', 'Ada']]))).resolves.toStrictEqual({
            application: 'vitral',
            permissions: [
                {
                    name: 'use',
                    relation: 'app.use',
                    roles: [
                        {
                            name: 'vitral-user',
                            members: [
                                { id: 'ada', kind: 'user', name: 'Ada' },
                                { id: 'eve', kind: 'user' },
                                { id: 'family', kind: 'group' },
                            ],
                        },
                    ],
                },
                {
                    name: 'configure',
                    relation: 'app.configure',
                    roles: [{ name: 'vitral-admin', members: [{ id: 'admins', kind: 'role' }] }],
                },
            ],
        });
    });

    it('should be empty when nobody has written anything yet', async () => {
        fetchMock.mockImplementation(() => reply({}, 404));

        await expect(service.get(new Map())).resolves.toMatchObject({
            permissions: [{ roles: [] }, { roles: [] }],
        });
    });
});
