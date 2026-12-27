import { AddressInfo } from 'node:net';
import { onTestFinished } from 'vitest';

import { HTTPServer } from '../src/server/crosscutting/http-server/classes/http-server.class';
import { IHTTPController, IHTTPMiddleware } from '../src/server/crosscutting/http-server/interfaces';
import { ErrorHandler } from '../src/server/crosscutting/common/middlewares';
import { IGuard } from '../src/server/auth/interfaces';
import { Permission } from '../src/package';

import { ADA } from './database.mock';
import { getLoggerService } from './logger-service.mock';

const enter: IHTTPMiddleware = {
    handle: (_request, response, next) => {
        response.locals['session'] = { id: 'session', user: { id: ADA, name: 'Ada' } };
        next();
    },
};
const refuse: IHTTPMiddleware = { handle: (_request, response) => void response.status(403).json({}) };

/** Everything is open for Ada, except what is written */
export const getGuard = (closed: (Permission | 'session')[] = []): IGuard => {
    // Looked at in each request: a test can add more later
    const guard = (name: Permission | 'session'): IHTTPMiddleware => ({
        handle: (...args) => (closed.includes(name) ? refuse : enter).handle(...args),
    });

    const doors = { use: guard('use'), can: guard };

    return { session: guard('session'), ...doors, withApplications: doors };
};

/** Real requests to a controller. Returns how to do them */
export async function serve(controller: IHTTPController, logger = getLoggerService()) {
    const server = new HTTPServer(0);
    const errorHandler = new ErrorHandler(logger);

    server.controller.add(controller);
    server.app.use(errorHandler.handle.bind(errorHandler));

    const listening = server.app.listen(0, '127.0.0.1');
    await new Promise((resolve) => listening.once('listening', resolve));
    onTestFinished(() => {
        listening.closeAllConnections();
        listening.close();
    });

    const url = `http://127.0.0.1:${(listening.address() as AddressInfo).port}`;
    const call = async (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => {
        const response = await fetch(`${url}${path}`, {
            method,
            redirect: 'manual',
            headers: { ...(body !== undefined && { 'content-type': 'application/json' }), ...headers },
            body: body === undefined ? undefined : JSON.stringify(body),
        });
        const json = response.headers.get('content-type')?.includes('json');

        return { status: response.status, headers: response.headers, body: json ? await response.json() : undefined };
    };

    return { url, call };
}
