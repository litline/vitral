import { inject, injectable } from 'inversify';
import { randomUUID } from 'node:crypto';

import { Claim, ClaimCreate, ClaimDecision, ClaimStatus } from '../../../package';

import { CommonTokens, IEnvironmentService } from '../../crosscutting/common';
import { conflict, HTTPError, notFound } from '../../crosscutting/common/errors/http-error';
import { DatabaseTokens, IDatabase } from '../../crosscutting/database';

import { hashKey, newKey } from '../functions/keys.function';
import { OPEN, VISIBLE } from '../functions/visible-files.function';
import { IClaimedLink, IClaimService } from '../interfaces/claim.service.interface';

/** Any number, the same in every server */
const LOCK = 8_471_327;

const MAX_OPEN = 3;
const MAX_A_DAY = 20;
/** Names of each claim that are shown */
const MAX_NAMES = 200;

type Dates = 'createdAt' | 'decidedAt';
type ClaimRow = Omit<Claim, Dates> & { createdAt: Date; decidedAt: Date | null };

const names = (from: string) =>
    `coalesce((select array_agg(name) from (${from} order by name limit ${MAX_NAMES}) as inside), '{}')`;

/** Without the ones that are empty: the contract does not have them */
const present = <T extends object>(row: T) =>
    Object.fromEntries(Object.entries(row).filter(([, value]) => value !== null)) as T;

/** What anybody can say against a link. It never closes anything alone: whoever administrates decides */
@injectable()
export class ClaimService implements IClaimService {
    constructor(
        @inject(DatabaseTokens.IDatabase) private readonly database: IDatabase,
        @inject(CommonTokens.IEnvironmentService) private readonly environment: Pick<IEnvironmentService, 'publicUrl'>,
    ) {}

    public async create(shareId: string, { secret, fileIds = [], ...claim }: ClaimCreate) {
        const id = randomUUID();
        const key = newKey();

        await this.database.transaction(async (transaction) => {
            const [share] = await transaction.query(
                `select from shares s where id = $1 and secret_hash = $2 and ${OPEN}`,
                [shareId, hashKey(secret)],
            );

            if (!share) {
                throw notFound('Link');
            }

            // One at a time, so they are counted well
            await transaction.query('select pg_advisory_xact_lock($1)', [LOCK]);

            const [{ waiting, today }] = await transaction.query<{ waiting: number; today: number }>(
                `select (count(*) filter (where share_id = $1 and state = 'open'))::int as waiting,
                    (count(*) filter (where created_at > now() - interval '1 day'))::int as today
                 from claims`,
                [shareId],
            );

            if (waiting >= MAX_OPEN || today >= MAX_A_DAY) {
                throw new HTTPError(429, 'TOO_MANY_CLAIMS', 'There are too many claims without an answer');
            }

            await transaction.query(
                `insert into claims (id, share_id, key_hash, reason, name, email, work, text)
                 values ($1, $2, $3, $4, $5, $6, $7, $8)`,
                [
                    id,
                    shareId,
                    hashKey(key),
                    claim.reason,
                    claim.name?.trim() || null,
                    claim.email?.trim() || null,
                    claim.work?.trim() || null,
                    claim.text.trim(),
                ],
            );

            if (fileIds.length) {
                const noted = await this.note(transaction, id, shareId, `${VISIBLE} and f.id = any($3::uuid[])`, [
                    fileIds,
                ]);

                if (noted < fileIds.length) {
                    throw notFound('File');
                }
            }
        });

        return { url: new URL(`/claims/${id}#${key}`, this.environment.publicUrl).href };
    }

    public async status(id: string, key: string) {
        const [row] = await this.database.query<
            Pick<ClaimStatus, 'answer' | 'state'> & { createdAt: Date; decidedAt: Date | null }
        >(
            `select state, answer, created_at as "createdAt", decided_at as "decidedAt"
             from claims where id = $1 and key_hash = $2`,
            [id, hashKey(key)],
        );

        if (!row) {
            throw notFound('Claim');
        }

        return this.toClaim(row);
    }

    public async list() {
        const rows = await this.database.query<ClaimRow>(
            `select c.id, c.state, c.reason, c.name, c.email, c.work, c.text, c.answer, c.blocking,
                c.created_at as "createdAt", c.decided_at as "decidedAt",
                ${names('select name from claim_files where claim_id = c.id')} as claimed,
                jsonb_build_object(
                    'id', s.id,
                    'title', s.title,
                    'owner', users.name,
                    'closed', s.closed_at is not null,
                    'count', (select count(*) from share_files where share_id = s.id and removed_at is null),
                    'files', to_jsonb(${names(
                        `select files.name from share_files join files on files.id = file_id
                         where share_id = s.id and removed_at is null`,
                    )})
                ) as share
             from claims c join shares s on s.id = share_id join users on users.id = s.owner_id
             order by c.state <> 'open', c.created_at desc limit 500`,
        );

        return rows.map((row) => this.toClaim(row));
    }

    public async pending() {
        const [{ count }] = await this.database.query<{ count: number }>(
            `select count(*)::int as count from claims where state = 'open'`,
        );

        return count;
    }

    public async decide(id: string, { accept, answer }: ClaimDecision) {
        return this.database.transaction(async (transaction) => {
            const [claim] = await transaction.query<IClaimedLink & { state: string; share: string }>(
                `select c.state, share_id as share, owner_id as owner, title
                 from claims c join shares on shares.id = share_id where c.id = $1 for update of c`,
                [id],
            );

            if (!claim) {
                throw notFound('Claim');
            }

            if (claim.state !== 'open') {
                throw conflict('CLAIM_DECIDED', 'It already has an answer');
            }

            await transaction.query(
                'update claims set state = $2, answer = $3, blocking = $4, decided_at = now() where id = $1',
                [id, accept ? 'accepted' : 'rejected', answer.trim(), accept],
            );

            const { owner, title } = claim;

            if (!accept) {
                return { owner, title };
            }

            const [named] = await transaction.query('select from claim_files where claim_id = $1 limit 1', [id]);

            // It said none: all of them
            if (!named) {
                await this.note(transaction, id, claim.share, 'sf.removed_at is null');
            }

            await transaction.query(
                `update shares set closed_at = now(), closed_by = 'claim', closed_reason = $2
                 where id = $1 and closed_at is null`,
                [claim.share, answer.trim()],
            );

            return { owner, title };
        });
    }

    public async unblock(id: string) {
        const [link] = await this.database.query<IClaimedLink>(
            `update claims set blocking = false from shares
             where claims.id = $1 and blocking and shares.id = share_id returning owner_id as owner, title`,
            [id],
        );

        if (!link) {
            throw notFound('Claim');
        }

        return link;
    }

    public async clean() {
        await this.database.query(
            `update claims set name = null, email = null, work = null, text = '', key_hash = null
             where decided_at < now() - interval '1 year' and key_hash is not null`,
        );
    }

    /** Writes which files of the link it is about. Returns how many */
    private async note(database: IDatabase, id: string, shareId: string, condition: string, params: unknown[] = []) {
        const rows = await database.query(
            `insert into claim_files (claim_id, file_id, name)
             select $1, f.id, f.name from share_files sf join files f on f.id = sf.file_id
             where sf.share_id = $2 and ${condition} returning claim_id`,
            [id, shareId, ...params],
        );

        return rows.length;
    }

    private toClaim<T extends { createdAt: Date; decidedAt: Date | null }>({ createdAt, decidedAt, ...row }: T) {
        return present({
            ...row,
            createdAt: createdAt.toISOString(),
            ...(decidedAt && { decidedAt: decidedAt.toISOString() }),
        });
    }
}
