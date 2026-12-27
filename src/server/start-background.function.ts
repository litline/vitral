import { Container } from 'inversify';

import { ActivityTokens, IActivityService } from './activity';
import { AuthTokens, ISessionService } from './auth';
import { CommonTokens, IEnvironmentService, ILoggerService } from './crosscutting/common';
import { DatabaseTokens, IDatabaseService } from './crosscutting/database';
import { HTTPServer } from './crosscutting/http-server/classes/http-server.class';
import { FilesTokens, ITrashService } from './files';
import { IClaimService, SharesTokens } from './shares';
import { IBlobDeletionService, ICleaningService, StorageTokens } from './storage';

const MINUTE = 60_000;

/** Whatever does not wait for a request. Returns how to stop it */
export async function startBackground(container: Container, internalServer: HTTPServer): Promise<() => Promise<void>> {
    const environment = container.get<IEnvironmentService>(CommonTokens.IEnvironmentService);
    const logger = container.get<ILoggerService>(CommonTokens.ILoggerService);
    const database = container.get<IDatabaseService>(DatabaseTokens.IDatabase);
    const deletions = container.get<IBlobDeletionService>(StorageTokens.IBlobDeletionService);
    const cleaning = container.get<ICleaningService>(StorageTokens.ICleaningService);
    const trash = container.get<ITrashService>(FilesTokens.ITrashService);
    const claims = container.get<IClaimService>(SharesTokens.IClaimService);
    const activity = container.get<IActivityService>(ActivityTokens.IActivityService);
    const sessions = container.get<ISessionService>(AuthTokens.ISessionService);

    if (environment.transferSecret.length < 32) {
        throw new Error('TRANSFER_SECRET needs 32 characters or more. Something like: openssl rand -hex 32');
    }

    await database.migrate();
    internalServer.start();

    /** One at a time, even when it takes longer than the wait */
    const every = (minutes: number, name: string, task: () => Promise<unknown>) => {
        let running = false;
        const run = async () => {
            if (running) {
                return;
            }

            running = true;

            try {
                await task();
            } catch (error) {
                logger.error('Task failed', { task: name, error });
            } finally {
                running = false;
            }
        };

        return setInterval(run, minutes * MINUTE);
    };

    const timers = [
        every(1, 'blob-deletion', () => deletions.run()),
        every(60, 'cleaning', () => cleaning.run()),
        every(60, 'trash', () => trash.expire()),
        every(60, 'claims', () => claims.clean()),
        every(60, 'activity', () => activity.clean()),
        every(60, 'sessions', () => sessions.clean()),
    ];

    return async () => {
        timers.forEach(clearInterval);
        await internalServer.close();
        await database.close();
    };
}
