import { inject, injectable } from 'inversify';
import { randomUUID } from 'node:crypto';

import { signGrant } from '../../../transfer/protocol/grant-token.function';
import { INode, IOffer, NODE_LIFE } from '../../../transfer/protocol/link.type';

import { CommonTokens, IEnvironmentService } from '../../crosscutting/common';
import { unavailable } from '../../crosscutting/common/errors/http-error';

import { grantExpiration } from '../functions/grant-expiration.function';
import { IConnectionService, INodeAccess } from '../interfaces/connection.service.interface';

/** Asking the STUN servers takes less than a second. When one does not answer, up to 3 */
const TIMEOUT = 10_000;

/** Passes the session descriptions between the browsers and the transfer service, so they can call each other */
@injectable()
export class ConnectionService implements IConnectionService {
    /** While one is replaced there are two: the last one that arrived is the new one */
    private readonly services: ((offer: IOffer) => void)[] = [];
    private readonly waiting = new Map<string, (sdp?: string) => void>();

    private node?: INode & { at: number };

    constructor(
        @inject(CommonTokens.IEnvironmentService)
        private readonly environment: Pick<IEnvironmentService, 'stunUrls' | 'transferSecret'>,
    ) {}

    public get available() {
        return !!this.services.length;
    }

    public attach(send: (offer: IOffer) => void) {
        this.services.push(send);

        return () => void this.services.splice(this.services.indexOf(send) >>> 0, 1);
    }

    public connect(user: string, sdp: string) {
        return new Promise<string>((resolve, reject) => {
            const id = randomUUID();
            const finish = (answer?: string) => {
                clearTimeout(timer);
                this.waiting.delete(id);

                if (answer) {
                    resolve(answer);
                } else {
                    reject(unavailable('The transfer service'));
                }
            };
            const timer = setTimeout(finish, TIMEOUT);

            this.waiting.set(id, finish);

            if (this.available) {
                this.services.at(-1)!({ id, user, sdp, stunUrls: this.environment.stunUrls });
            } else {
                finish();
            }
        });
    }

    public answer(id: string, sdp?: string) {
        this.waiting.get(id)?.(sdp);
    }

    public announce(node: INode) {
        this.node = { ...node, at: Date.now() };
    }

    public access(user: string, endpoint: string): INodeAccess {
        if (!this.node || Date.now() - this.node.at > NODE_LIFE) {
            throw unavailable('The transfer service of the app');
        }

        const { at: _at, ...node } = this.node;

        return {
            ...node,
            ticket: signGrant(
                { kind: 'connect', user, endpoint, exp: grantExpiration(user) },
                this.environment.transferSecret,
            ),
        };
    }
}
