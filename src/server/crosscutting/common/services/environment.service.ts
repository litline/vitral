import { injectable } from 'inversify';

import { parseSize } from '../functions/parse-size.function';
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
    public readonly internalPort;
    public readonly databaseUrl;
    public readonly oauthIssuerUrl;
    public readonly oauthClientId;
    public readonly oauthClientSecret;
    public readonly ketoReadUrl;
    public readonly ketoApplication;
    public readonly authUrl;
    public readonly blockIoUrl;
    public readonly blockIoToken;
    public readonly transferSecret;
    public readonly stunUrls;
    public readonly installersRepository;
    public readonly defaultQuota;
    public readonly storageLimit;
    public readonly appVersion;
    public readonly appRevision;

    constructor() {
        this.serverPort = process.env['SERVER_PORT'] || '4300';
        this.ssrUrl = `${process.env['SSR_URL'] || 'http://localhost'}:${this.serverPort}`;
        this.publicUrl = process.env['PUBLIC_URL'] || 'http://localhost:4300';
        this.allowedOrigins = list(process.env['ALLOWED_ORIGINS'] || '');
        this.logLevel = (process.env['LOG_LEVEL'] || 'info').toLowerCase();
        this.logFormat = (process.env['LOG_FORMAT'] || 'json').toLowerCase();
        this.internalPort = process.env['INTERNAL_PORT'] || '4301';
        this.databaseUrl = process.env['DATABASE_URL'] || 'postgres://vitral:vitral@localhost:5433/vitral';
        this.oauthIssuerUrl = process.env['OAUTH_ISSUER_URL'] || 'http://localhost:4444/';
        this.oauthClientId = process.env['OAUTH_CLIENT_ID'] || 'vitral';
        this.oauthClientSecret = process.env['OAUTH_CLIENT_SECRET'] || '';
        this.ketoReadUrl = process.env['KETO_READ_URL'] || 'http://localhost:4466';
        this.ketoApplication = process.env['KETO_APPLICATION'] || 'vitral';
        this.authUrl = process.env['AUTH_URL'] || undefined;
        this.blockIoUrl = process.env['BLOCK_IO_URL'] || 'http://localhost:8080';
        this.blockIoToken = process.env['BLOCK_IO_TOKEN'] || undefined;
        this.transferSecret = process.env['TRANSFER_SECRET'] || '';
        this.stunUrls = list(process.env['STUN_URLS'] ?? 'stun:stun.cloudflare.com:3478,stun:stun.l.google.com:19302');
        this.installersRepository = process.env['INSTALLERS_REPOSITORY'] || undefined;
        this.defaultQuota = parseSize(process.env['DEFAULT_QUOTA'] || '20GB');
        this.storageLimit = parseSize(process.env['STORAGE_LIMIT'] || '80GB');
        this.appVersion = process.env['APP_VERSION'] || undefined;
        this.appRevision = process.env['APP_REVISION'] || undefined;
    }
}
