import { createHash, randomBytes } from 'node:crypto';

import { injectable } from 'inversify';

import { IAppLogin, IAppLoginService, IEntered } from '../interfaces/app-login.service.interface';

/** The app is already waiting for it */
const LIFE = 60_000;
const CHALLENGE = /^[\w-]{43}$/;

const hash = (text: string) => createHash('sha256').update(text).digest('base64url');

/**
 * The app never asks for a password: it opens the browser of the user, which has its passwords, its passkeys and maybe
 * its session, and waits in a port that only its own device reaches (RFC 8252). What comes back that way is of no use
 * without the secret of the app, which only comes here
 */
@injectable()
export class AppLoginService implements IAppLoginService {
    private readonly waiting = new Map<string, IEntered & { challenge: string; until: number }>();

    public read({ app, challenge }: Record<string, unknown>): IAppLogin | undefined {
        if (app === undefined) {
            return undefined;
        }

        const port = Number(app);

        if (!Number.isInteger(port) || port < 1024 || port > 65_535 || !CHALLENGE.test(String(challenge))) {
            throw new Error('This is not a login of the app');
        }

        return { port, challenge: String(challenge) };
    }

    public enter({ port, challenge }: IAppLogin, entered: IEntered) {
        const code = randomBytes(32).toString('base64url');

        this.clean();
        this.waiting.set(hash(code), { ...entered, challenge, until: Date.now() + LIFE });

        return `http://127.0.0.1:${port}/?code=${code}`;
    }

    public take(code: unknown, verifier: unknown) {
        this.clean();

        const id = hash(String(code));
        const found = this.waiting.get(id);

        this.waiting.delete(id);

        return found && hash(String(verifier)) === found.challenge
            ? { user: found.user, tokens: found.tokens }
            : undefined;
    }

    private clean() {
        for (const [id, { until }] of this.waiting) {
            if (until < Date.now()) {
                this.waiting.delete(id);
            }
        }
    }
}
