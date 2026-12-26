import { inject, injectable } from 'inversify';
import { createHash, randomBytes } from 'node:crypto';

import { CommonTokens, ILoggerService } from '../../crosscutting/common';
import { DatabaseTokens, IDatabase } from '../../crosscutting/database';
import { IUser } from '../../people';

import { AuthTokens } from '../auth.tokens';
import { ICurrentSession, IOAuthService, ISessionService, ITokens } from '../interfaces';

export const SESSION_DAYS = 30;

/** How often Ory is asked if the session is still valid: closing it there takes this much to arrive here */
const CHECK_MINUTES = 15;

interface ISessionRow {
    userId: string;
    name: string;
    email: string | null;
    old: boolean;
}

const hash = (token: string) => createHash('sha256').update(token).digest('hex');

/** The browser only has a random value: who it is, and the tokens of Ory, stay here */
@injectable()
export class SessionService implements ISessionService {
    /** Several requests of the same page arrive at once, and a refresh token can only be used one time */
    private readonly checking = new Map<string, Promise<boolean>>();

    constructor(
        @inject(DatabaseTokens.IDatabase) private readonly database: IDatabase,
        @inject(AuthTokens.IOAuthService) private readonly oauthService: Pick<IOAuthService, 'refresh'>,
        @inject(CommonTokens.ILoggerService) private readonly loggerService: ILoggerService,
    ) {}

    public async create({ id }: IUser, { idToken, refreshToken }: ITokens) {
        const token = randomBytes(32).toString('base64url');

        await this.database.query(
            `insert into sessions (id, user_id, id_token, refresh_token, expires_at)
             values ($1, $2, $3, $4, now() + make_interval(days => $5))`,
            [hash(token), id, idToken ?? null, refreshToken ?? null, SESSION_DAYS],
        );

        return token;
    }

    public async get(token: string | undefined): Promise<ICurrentSession | undefined> {
        if (!token) {
            return undefined;
        }

        const id = hash(token);
        const [row] = await this.database.query<ISessionRow>(
            `select user_id as "userId", name, email, checked_at < now() - make_interval(mins => $2) as old
             from sessions join users on users.id = user_id
             where sessions.id = $1 and expires_at > now()`,
            [id, CHECK_MINUTES],
        );

        if (!row || (row.old && !(await this.check(id)))) {
            return undefined;
        }

        return { id, user: { id: row.userId, name: row.name, email: row.email ?? undefined } };
    }

    public async delete(token: string | undefined) {
        const [row] = await this.database.query<{ idToken: string | null }>(
            'delete from sessions where id = $1 returning id_token as "idToken"',
            [hash(token ?? '')],
        );

        return row?.idToken ?? undefined;
    }

    public async clean() {
        await this.database.query('delete from sessions where expires_at < now()');
    }

    private check(id: string) {
        const running =
            this.checking.get(id) ??
            this.refresh(id)
                .catch((error) => {
                    // Ory does not answer: it is not a reason to throw everybody out
                    this.loggerService.warn('Session could not be checked', { error });

                    return true;
                })
                .finally(() => this.checking.delete(id));

        this.checking.set(id, running);

        return running;
    }

    /** Whether it is still valid. The row stays locked meanwhile, in case there is another server */
    private refresh(id: string) {
        return this.database.transaction(async (transaction) => {
            const [row] = await transaction.query<{ refreshToken: string | null; old: boolean }>(
                `select refresh_token as "refreshToken", checked_at < now() - make_interval(mins => $2) as old
                 from sessions where id = $1 for update`,
                [id, CHECK_MINUTES],
            );

            if (!row?.old) {
                return !!row;
            }

            const tokens = row.refreshToken ? await this.oauthService.refresh(row.refreshToken) : undefined;

            if (!tokens) {
                await transaction.query('delete from sessions where id = $1', [id]);

                return false;
            }

            await transaction.query(
                `update sessions set checked_at = now(), id_token = coalesce($2, id_token),
                    refresh_token = coalesce($3, refresh_token) where id = $1`,
                [id, tokens.idToken ?? null, tokens.refreshToken ?? null],
            );

            return true;
        });
    }
}
