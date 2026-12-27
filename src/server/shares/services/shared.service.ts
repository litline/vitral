import { inject, injectable } from 'inversify';

import { ShareFile } from '../../../package';
import { readToken, signGrant, signToken } from '../../../transfer/protocol/grant-token.function';
import { guestOf } from '../../../transfer/protocol/link.type';
import { PART_SIZE } from '../../../transfer/protocol/parts.function';

import { AccessTokens, IAccessService } from '../../access';
import { CommonTokens, IEnvironmentService } from '../../crosscutting/common';
import { HTTPError, notFound } from '../../crosscutting/common/errors/http-error';
import { DatabaseTokens, IDatabase } from '../../crosscutting/database';
import { TransfersTokens } from '../../transfers/transfers.tokens';
import type { IConnectionService } from '../../transfers/interfaces/connection.service.interface';

import { hashKey, passSecret } from '../functions/keys.function';
import { checkPassword } from '../functions/password.function';
import { OPEN, VISIBLE } from '../functions/visible-files.function';
import { ISharedService } from '../interfaces/shared.service.interface';

/** Seconds. The transfer service only trusts what is signed: closing a link takes this much to stop what is moving */
const GRANT = 5 * 60;
/** Seconds. It is looked at again with every file, so it only saves asking for the password */
const PASS = 12 * 60 * 60;

const MAX_ATTEMPTS = 10;
const ATTEMPTS_AGAIN = `interval '15 minutes'`;

interface IPass {
    share: string;
    /** Of the password. With another one, it is of no use */
    password: string;
    exp: number;
}

interface IOpenRow {
    title: string;
    owner: string;
    secretHash: string;
    passwordHash: string | null;
    expiresAt: Date | null;
}

const seconds = () => Math.floor(Date.now() / 1000);
/** Says that the password changed, and nothing about it */
const mark = (hash: string | null) => (hash ? hashKey(hash).slice(0, 16) : '');

@injectable()
export class SharedService implements ISharedService {
    constructor(
        @inject(DatabaseTokens.IDatabase) private readonly database: IDatabase,
        @inject(AccessTokens.IAccessService) private readonly accessService: Pick<IAccessService, 'permissions'>,
        @inject(TransfersTokens.IConnectionService)
        private readonly connectionService: Pick<IConnectionService, 'connect'>,
        @inject(CommonTokens.IEnvironmentService)
        private readonly environment: Pick<IEnvironmentService, 'stunUrls' | 'transferSecret'>,
    ) {}

    public async open(id: string, secret: string, password?: string) {
        const share = await this.find(id);

        if (share.secretHash !== hashKey(secret)) {
            throw notFound('Link');
        }

        if (share.passwordHash) {
            await this.enter(id, share.passwordHash, password);
        }

        const files = await this.database.query<ShareFile>(
            `select f.id, f.name, f.size, f.media_type as type, sf.path
             from share_files sf join files f on f.id = sf.file_id where sf.share_id = $1 and ${VISIBLE}`,
            [id],
        );

        // As if it was not there: it has nothing to say
        if (!files.length) {
            throw notFound('Link');
        }

        const pass: IPass = { share: id, password: mark(share.passwordHash), exp: seconds() + PASS };

        return {
            title: share.title,
            ...(share.expiresAt && { expiresAt: share.expiresAt.toISOString() }),
            files,
            pass: signToken(pass, passSecret(this.environment.transferSecret)),
            stunUrls: this.environment.stunUrls,
        };
    }

    public async download(id: string, fileId: string, pass: string) {
        const { expiresAt } = await this.pass(id, pass);
        const [file] = await this.database.query<{ blob: string; size: number }>(
            `select f.blob_id as blob, f.size from share_files sf join files f on f.id = sf.file_id
             where sf.share_id = $1 and sf.file_id = $2 and ${VISIBLE}`,
            [id, fileId],
        );

        if (!file) {
            throw notFound('File');
        }

        // Rounded up: with less than a second left it would be old already
        const end = expiresAt ? Math.ceil(expiresAt.getTime() / 1000) : Infinity;
        const exp = Math.min(seconds() + GRANT, end);

        return {
            partSize: PART_SIZE,
            token: signGrant(
                { kind: 'download', user: guestOf(id), ...file, partSize: PART_SIZE, exp },
                this.environment.transferSecret,
            ),
            expiresAt: new Date(exp * 1000).toISOString(),
        };
    }

    public async connect(id: string, pass: string, sdp: string) {
        await this.pass(id, pass);

        return this.connectionService.connect(guestOf(id), sdp);
    }

    private async pass(id: string, token: string) {
        const pass = readToken<IPass>(token, passSecret(this.environment.transferSecret));

        if (pass?.share !== id) {
            throw notFound('Link');
        }

        const share = await this.find(id);

        if (mark(share.passwordHash) !== pass.password) {
            throw notFound('Link');
        }

        return share;
    }

    private async find(id: string) {
        const [share] = await this.database.query<IOpenRow>(
            `select title, owner_id as owner, secret_hash as "secretHash", password_hash as "passwordHash",
                expires_at as "expiresAt"
             from shares s join users on users.id = owner_id where s.id = $1 and can_share and ${OPEN}`,
            [id],
        );

        // Whoever can not enter anymore does not share either
        if (!share || !(await this.accessService.permissions(share.owner)).use) {
            throw notFound('Link');
        }

        return share;
    }

    private async enter(id: string, hash: string, password?: string) {
        if (!password) {
            throw new HTTPError(403, 'PASSWORD_NEEDED', 'This link has a password');
        }

        // Noted before looking at it: many at once would all be looked at
        const attempt = await this.database.query(
            `update shares set
                attempts = case when attempts_since < now() - ${ATTEMPTS_AGAIN} then 1 else attempts + 1 end,
                attempts_since = case when attempts_since < now() - ${ATTEMPTS_AGAIN} then now() else attempts_since end
             where id = $1 and (attempts < $2 or attempts_since < now() - ${ATTEMPTS_AGAIN}) returning id`,
            [id, MAX_ATTEMPTS],
        );

        if (!attempt.length) {
            throw new HTTPError(429, 'TOO_MANY_ATTEMPTS', 'Too many wrong passwords. It can be tried again later');
        }

        if (!(await checkPassword(password, hash))) {
            throw new HTTPError(403, 'PASSWORD_WRONG', 'That is not the password');
        }

        await this.database.query('update shares set attempts = greatest(attempts - 1, 0) where id = $1', [id]);
    }
}
