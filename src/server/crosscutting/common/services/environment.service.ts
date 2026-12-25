import { injectable } from 'inversify';

import { IEnvironmentService } from '../interfaces/environment.service.interface';

/** Values separated by commas */
const list = (value: string) =>
    value
        .split(',')
        .map((item) => item.trim())
        .filter(Boolean);

@injectable()
export class EnvironmentService implements IEnvironmentService {
    public readonly serverPort;
    public readonly ssrUrl;
    public readonly publicUrl;
    public readonly allowedOrigins;
    public readonly logLevel;
    public readonly logFormat;
    public readonly appVersion;
    public readonly appRevision;

    constructor() {
        this.serverPort = process.env['SERVER_PORT'] || '4200';
        this.ssrUrl = `${process.env['SSR_URL'] || 'http://localhost'}:${this.serverPort}`;
        this.publicUrl = process.env['PUBLIC_URL'] || 'http://localhost:4200';
        this.allowedOrigins = list(process.env['ALLOWED_ORIGINS'] || '');
        this.logLevel = (process.env['LOG_LEVEL'] || 'info').toLowerCase();
        this.logFormat = (process.env['LOG_FORMAT'] || 'json').toLowerCase();
        this.appVersion = process.env['APP_VERSION'] || undefined;
        this.appRevision = process.env['APP_REVISION'] || undefined;
    }
}
