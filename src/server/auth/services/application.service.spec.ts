import { createServer } from 'node:http';
import { AddressInfo } from 'node:net';
import { exportJWK, generateKeyPair, SignJWT, UnsecuredJWT } from 'jose';

import { getDatabase } from '@mocks/database.mock';
import { getLoggerService } from '@mocks/logger-service.mock';

import { ApplicationService } from './application.service';

const ISSUER = 'http://ory';

describe('ApplicationService', () => {
    let database: Awaited<ReturnType<typeof getDatabase>>;
    let hydra: ReturnType<typeof createServer>;
    let service: ApplicationService;
    let keys: Awaited<ReturnType<typeof generateKeyPair>>;
    let status = 200;
    const issuer = vi.fn();
    const later = () => Math.floor(Date.now() / 1000) + 60;

    const sign = (claims: object = {}, key = keys.privateKey, header = {}) =>
        new SignJWT({ iss: ISSUER, aud: ['vitral'], sub: 'surco', client_id: 'surco', exp: later(), ...claims })
            .setProtectedHeader({ alg: 'RS256', kid: 'one', ...header })
            .sign(key);

    beforeAll(async () => {
        database = await getDatabase();
        keys = await generateKeyPair('RS256');
        const body = JSON.stringify({ keys: [{ ...(await exportJWK(keys.publicKey)), kid: 'one', alg: 'RS256' }] });
        hydra = createServer((_request, response) => void response.writeHead(status).end(body));
        await new Promise<void>((resolve) => hydra.listen(0, '127.0.0.1', resolve));
    });
    afterAll(async () => {
        hydra.close();
        await database.close();
    });
    beforeEach(async () => {
        await database.query('truncate users cascade');
        status = 200;
        issuer.mockResolvedValue({
            issuer: ISSUER,
            keysUrl: `http://127.0.0.1:${(hydra.address() as AddressInfo).port}/jwks.json`,
        });
        service = new ApplicationService(database, { issuer }, { ketoApplication: 'vitral' }, getLoggerService());
    });

    it('should know the client of a token of Hydra', async () => {
        await expect(service.identify(await sign())).resolves.toBe('surco');
    });

    it.each<[string, () => Promise<string> | string]>([
        ['is old', () => sign({ exp: 1000 })],
        ['has no end', () => sign({ exp: undefined })],
        ['is not of use yet', () => sign({ nbf: later() })],
        ['is for another application', () => sign({ aud: ['block-io'] })],
        ['is for nobody', () => sign({ aud: undefined })],
        ['is of another Hydra', () => sign({ iss: 'http://other' })],
        ['is of a person', () => sign({ sub: 'aaaaaaaa-0000-4000-8000-000000000001' })],
        ['does not say the client', () => sign({ client_id: undefined })],
        ['is signed with another key', async () => sign({}, (await generateKeyPair('RS256')).privateKey)],
        ['is signed with a key nobody knows', () => sign({}, keys.privateKey, { kid: 'two' })],
        [
            'is not signed',
            () => new UnsecuredJWT({ iss: ISSUER, aud: 'vitral', sub: 'a', client_id: 'a', exp: later() }).encode(),
        ],
        ['was changed', async () => (await sign()).replace(/\.[^.]+\./, `.${btoa('{"sub":"admin"}')}.`)],
        ['is not a token', () => 'ory_at_something'],
        ['is nothing', () => ''],
    ])('should refuse one that %s', async (_, token) => {
        await expect(service.identify(await token())).resolves.toBeUndefined();
    });

    it('should say that Ory is down, and not that the token is wrong', async () => {
        status = 500;
        await expect(service.identify(await sign())).rejects.toMatchObject({ status: 503 });

        issuer.mockRejectedValueOnce(new TypeError('fetch failed'));
        await expect(service.identify(await sign())).rejects.toMatchObject({ status: 503 });
    });

    it('should give each application one owner, always the same', async () => {
        const [one, again] = await Promise.all([service.owner('surco'), service.owner('surco')]);
        const fresh = new ApplicationService(database, { issuer }, { ketoApplication: 'vitral' }, getLoggerService());

        expect(one).toStrictEqual({ id: expect.any(String), name: 'surco' });
        expect(again).toStrictEqual(one);
        await expect(fresh.owner('surco')).resolves.toStrictEqual(one);
        expect((await fresh.owner('other')).id).not.toBe(one.id);
        await expect(database.query('select name from users order by name')).resolves.toStrictEqual([
            { name: 'other' },
            { name: 'surco' },
        ]);
    });
});
