import { inject, injectable } from 'inversify';
import { createRemoteJWKSet, errors, jwtVerify } from 'jose';
import { randomUUID } from 'node:crypto';

import { CommonTokens, IEnvironmentService, ILoggerService } from '../../crosscutting/common';
import { unavailable } from '../../crosscutting/common/errors/http-error';
import { DatabaseTokens, IDatabase } from '../../crosscutting/database';
import { IUser } from '../../people';

import { AuthTokens } from '../auth.tokens';
import { IApplicationService, IOAuthService } from '../interfaces';

/** Any number, the same in every server */
const LOCK = 8_471_329;
/** How long its owner is remembered. It is also how exact its last visit is */
const MEMORY = 5 * 60_000;
/** The keys could not be read. Anything else is wrong in the token */
const OURS = ['ERR_JOSE_GENERIC', 'ERR_JWKS_INVALID', 'ERR_JWKS_TIMEOUT'];

@injectable()
export class ApplicationService implements IApplicationService {
    private readonly owners = new Map<string, { until: number; owner: Promise<IUser> }>();
    private keys?: ReturnType<typeof createRemoteJWKSet>;

    constructor(
        @inject(DatabaseTokens.IDatabase) private readonly database: IDatabase,
        @inject(AuthTokens.IOAuthService) private readonly oauthService: Pick<IOAuthService, 'issuer'>,
        @inject(CommonTokens.IEnvironmentService)
        private readonly environment: Pick<IEnvironmentService, 'ketoApplication'>,
        @inject(CommonTokens.ILoggerService) private readonly loggerService: Pick<ILoggerService, 'audit'>,
    ) {}

    public async identify(token: string) {
        try {
            const { issuer, keysUrl } = await this.oauthService.issuer();

            // They are asked once, and again when a token comes with one that is new
            this.keys ??= createRemoteJWKSet(new URL(keysUrl));

            const { payload } = await jwtVerify(token, this.keys, {
                issuer,
                audience: this.environment.ketoApplication,
                algorithms: ['RS256'],
                requiredClaims: ['exp', 'sub', 'client_id'],
            });
            const { sub, client_id: clientId } = payload;

            // With the token of a person, `sub` is the person: an application can not enter with it
            return typeof clientId === 'string' && clientId === sub ? clientId : undefined;
        } catch (cause) {
            if (cause instanceof errors.JOSEError && !OURS.includes(cause.code)) {
                return undefined;
            }

            throw Object.assign(unavailable('Ory'), { cause });
        }
    }

    public owner(clientId: string) {
        const now = Date.now();
        const known = this.owners.get(clientId);

        if (known && known.until > now) {
            return known.owner;
        }

        const owner = this.find(clientId);

        this.owners.set(clientId, { until: now + MEMORY, owner });
        owner.catch(() => this.owners.delete(clientId));

        return owner;
    }

    private find(clientId: string) {
        return this.database.transaction(async (transaction) => {
            // Two at once would create it twice
            await transaction.query('select pg_advisory_xact_lock($1)', [LOCK]);

            const [known] = await transaction.query<{ id: string; name: string }>(
                `update users set last_seen_at = now() from applications
                 where client_id = $1 and users.id = user_id returning users.id, name`,
                [clientId],
            );

            if (known) {
                return known;
            }

            const owner = { id: randomUUID(), name: clientId };

            await transaction.query('insert into users (id, name) values ($1, $2)', [owner.id, owner.name]);
            await transaction.query('insert into applications (client_id, user_id) values ($1, $2)', [
                clientId,
                owner.id,
            ]);
            this.loggerService.audit('application.enter', { application: clientId, user: owner.id });

            return owner;
        });
    }
}
