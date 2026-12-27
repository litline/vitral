import { ApplicationConfig, mergeApplicationConfig } from '@angular/core';
import { provideServerRendering, withRoutes } from '@angular/ssr';

import { providePreview } from '@common/providers/preview.provider';
import { provideServerApi } from '@common/providers/server-api.provider';

import { appConfig } from './app.config';
import { serverRoutes } from './app.routes.server';

const serverConfig: ApplicationConfig = {
    providers: [provideServerRendering(withRoutes(serverRoutes)), provideServerApi(), providePreview()],
};

export const config = mergeApplicationConfig(appConfig, serverConfig);
