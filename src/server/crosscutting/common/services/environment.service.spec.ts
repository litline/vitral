import { EnvironmentService } from './environment.service';

describe('EnvironmentService', () => {
    describe('EnvironmentService instance', () => {
        beforeEach(() => {
            // Clean on every test
            process.env = {};
        });
        it('should instance', () => {
            const instance = new EnvironmentService();

            expect(instance).instanceOf(EnvironmentService);
        });

        it('should set default value for server port', () => {
            const instance = new EnvironmentService();

            expect(instance.serverPort).toBe('4300');
        });

        it('should set value for server port', () => {
            process.env['SERVER_PORT'] = '4000';
            const instance = new EnvironmentService();

            expect(instance.serverPort).toBe('4000');
        });

        it('should set default value for ssr url', () => {
            const instance = new EnvironmentService();

            expect(instance.ssrUrl).toBe('http://localhost:4300');
        });

        it('should set default value for ssr url mixed with defined port', () => {
            process.env['SERVER_PORT'] = '4000';
            const instance = new EnvironmentService();

            expect(instance.ssrUrl).toBe('http://localhost:4000');
        });

        it('should set value for ssr url mixed with defined port', () => {
            process.env['SSR_URL'] = 'https://vitral';
            process.env['SERVER_PORT'] = '4000';
            const instance = new EnvironmentService();

            expect(instance.ssrUrl).toBe('https://vitral:4000');
        });

        it.each([
            ['publicUrl', 'http://localhost:4300'],
            ['logLevel', 'info'],
            ['logFormat', 'json'],
        ] as const)('should set default value for %s', (key, expected) => {
            const instance = new EnvironmentService();

            expect(instance[key]).toBe(expected);
        });

        it.each([
            ['PUBLIC_URL', 'publicUrl'],
            ['LOG_LEVEL', 'logLevel'],
            ['LOG_FORMAT', 'logFormat'],
            ['APP_VERSION', 'appVersion'],
            ['APP_REVISION', 'appRevision'],
        ] as const)('should read %s', (variable, key) => {
            process.env[variable] = 'https://value';
            const instance = new EnvironmentService();

            expect(instance[key]).toBe('https://value');
        });

        it('should understand the limits', () => {
            process.env['DEFAULT_QUOTA'] = '5GB';

            expect(new EnvironmentService()).toMatchObject({ defaultQuota: 5e9, storageLimit: 80e9 });
        });

        it('should not allow other origins by default', () => {
            expect(new EnvironmentService().allowedOrigins).toStrictEqual([]);
        });

        it('should read the list of allowed origins', () => {
            process.env['ALLOWED_ORIGINS'] = 'https://a.dev, https://b.dev';

            expect(new EnvironmentService().allowedOrigins).toStrictEqual(['https://a.dev', 'https://b.dev']);
        });
    });
});
