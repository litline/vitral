import { inject, injectable } from 'inversify';
import { randomUUID } from 'node:crypto';

import { IOffer } from '../../../transfer/protocol/link.type';

import { CommonTokens, IEnvironmentService } from '../../crosscutting/common';
import { unavailable } from '../../crosscutting/common/errors/http-error';

import { IConnectionService } from '../interfaces/connection.service.interface';

/** Asking the STUN servers takes less than a second. When one does not answer, up to 3 */
const TIMEOUT = 10_000;

/** Passes the session descriptions between the browsers and the transfer service, so they can call each other */
@injectable()
export class ConnectionService implements IConnectionService {
    /** While one is replaced there are two: the last one that arrived is the new one */
    private readonly services: ((offer: IOffer) => void)[] = [];
    private readonly waiting = new Map<string, (sdp?: string) => void>();

    constructor(
        @inject(CommonTokens.IEnvironmentService) private readonly environment: Pick<IEnvironmentService, 'stunUrls'>,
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
}
