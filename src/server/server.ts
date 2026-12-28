import 'reflect-metadata';

import {
    AngularNodeAppEngine,
    createNodeRequestHandler,
    isMainModule,
    writeResponseToNodeResponse,
} from '@angular/ssr/node';
import express from 'express';
import { Container } from 'inversify';
import { join } from 'node:path';

// HTTP
import { HTTPServer } from './crosscutting/http-server/classes/http-server.class';
import { NotFoundHTTPResponse } from './crosscutting/http-server/classes/responses';
import { IHTTPController, IHTTPMiddleware } from './crosscutting/http-server/interfaces';
// Modules
import { accessModule } from './access';
import { activityModule } from './activity';
import { adminModule, AdminTokens } from './admin';
import { authModule, AuthTokens } from './auth';
import {
    commonModule,
    CommonTokens,
    IEnvironmentService,
    IErrorHandler,
    ILoggerService,
} from './crosscutting/common';
import { captureConsole } from './crosscutting/common/functions/capture-console.function';
import { databaseModule } from './crosscutting/database';
import { healthCheckModule, HealthCheckTokens, IHealthCheckController } from './crosscutting/health-check';
import { filesModule, FilesTokens } from './files';
import { foldersModule, FoldersTokens } from './folders';
import { installersModule, InstallersTokens } from './installers';
import { peopleModule } from './people';
import { sharesModule, SharesTokens } from './shares';
import { startBackground } from './start-background.function';
import { storageModule } from './storage';
import { tagsModule, TagsTokens } from './tags';
import { transfersModule, TransfersTokens } from './transfers';
import { uploadsModule, UploadsTokens } from './uploads';

const browserDistFolder = join(import.meta.dirname, '../browser');

const angularApp = new AngularNodeAppEngine();

const appContainer = new Container();
appContainer.load(
    accessModule,
    activityModule,
    adminModule,
    authModule,
    commonModule,
    databaseModule,
    filesModule,
    foldersModule,
    healthCheckModule,
    installersModule,
    peopleModule,
    sharesModule,
    storageModule,
    tagsModule,
    transfersModule,
    uploadsModule,
);

const environment = appContainer.get<IEnvironmentService>(CommonTokens.IEnvironmentService);
const logger = appContainer.get<ILoggerService>(CommonTokens.ILoggerService);
const errorHandler = appContainer.get<IErrorHandler>(CommonTokens.IErrorHandler);
const requestId = appContainer.get<IHTTPMiddleware>(CommonTokens.IRequestId);
const cors = appContainer.get<IHTTPMiddleware>(CommonTokens.ICORS);
const securityHeaders = appContainer.get<IHTTPMiddleware>(CommonTokens.ISecurityHeaders);
const validateOrigin = appContainer.get<IHTTPMiddleware>(CommonTokens.IValidateOrigin);
const language = appContainer.get<IHTTPMiddleware>(CommonTokens.ILanguage);

const healthCheckController = appContainer.get<IHealthCheckController>(HealthCheckTokens.IHealthCheckController);

const server = new HTTPServer(Number(environment.serverPort));

server.middleware.add(requestId);
server.middleware.add(securityHeaders);
server.middleware.add(cors);
server.middleware.add(language);

const api: IHTTPController = {
    path: '/api',
    middlewares: { before: [validateOrigin] },
    routes: [],
    subControllers: [
        AuthTokens.IMeController,
        AuthTokens.IQuotaController,
        FilesTokens.IFilesController,
        FilesTokens.ITrashController,
        TagsTokens.ITagsController,
        FoldersTokens.IFoldersController,
        UploadsTokens.IUploadsController,
        TransfersTokens.IConnectionsController,
        InstallersTokens.IInstallersController,
        SharesTokens.ISharesController,
        SharesTokens.ISharedController,
        SharesTokens.IClaimsController,
        SharesTokens.ISharingAdminController,
        AdminTokens.IAdminController,
    ].map((token) => appContainer.get<IHTTPController>(token)),
};

const controllers = [healthCheckController, appContainer.get<IHTTPController>(AuthTokens.IAuthController), api];

controllers.forEach((controller) => server.controller.add(controller));

/** Neither a route of the API that does not exist is a screen */
server.app.use('/api', (_request, response) => void new NotFoundHTTPResponse('Route not found').reply(response));

/**
 * Serve static files from /browser
 */
server.app.use(
    express.static(browserDistFolder, {
        maxAge: '1y',
        index: false,
        redirect: false,
    }),
);

/**
 * Handle all other requests by rendering the Angular application.
 */
server.app.use((req, res, next) => {
    angularApp
        .handle(req)
        .then((response) => (response ? writeResponseToNodeResponse(response, res) : next()))
        .catch(next);
});

/** Whatever failed above */
server.app.use(errorHandler.handle.bind(errorHandler));

/** Only for the transfer service. This port is never published */
const internalServer = new HTTPServer(Number(environment.internalPort));

internalServer.middleware.add(requestId);
internalServer.controller.add(appContainer.get<IHTTPController>(TransfersTokens.ILinkController));
internalServer.app.use(errorHandler.handle.bind(errorHandler));

/**
 * Start the server if this module is the main entry point, or it is ran via PM2.
 * The server listens on the port defined by the `SERVER_PORT` environment variable, or defaults to 4300.
 */
if (isMainModule(import.meta.url) || process.env['pm_id']) {
    captureConsole(logger);

    try {
        const stop = await startBackground(appContainer, internalServer);
        server.start();
        logger.info('Server listening', { port: server.port, internal_port: internalServer.port });

        ['SIGTERM', 'SIGINT'].forEach((signal) => process.once(signal, () => void stop().then(() => process.exit(0))));
    } catch (error) {
        logger.error('Server can not start', { error });
        throw error;
    }
}

/** In development this module is loaded again with every change: the one before has to leave the port */
const development = globalThis as { stopVitral?: Promise<() => Promise<void>> };
let ready: Promise<unknown> | undefined;

/**
 * Request handler used by the Angular CLI (for dev-server and during build) or Firebase Cloud Functions.
 */
export const reqHandler = createNodeRequestHandler(async (request, response, next) => {
    ready ??= development.stopVitral = Promise.resolve(development.stopVitral)
        .then((stop) => stop?.())
        .then(() => startBackground(appContainer, internalServer));
    await ready;
    server.app(request as express.Request, response as express.Response, next);
});
