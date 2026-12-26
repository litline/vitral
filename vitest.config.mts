import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

// Tests of the server and the client of the API. The Angular ones run with `ng test` (angular.json)
export default defineConfig({
    resolve: {
        alias: {
            '@mocks': fileURLToPath(new URL('./mocks', import.meta.url)),
        },
    },
    test: {
        globals: true,
        environment: 'node',
        include: ['src/{block-io,metadata,package,rules,server,transfer}/**/*.spec.ts'],
        mockReset: true,
        // Each file with a database starts a PostgreSQL of its own
        hookTimeout: 60_000,
        coverage: {
            reportsDirectory: 'coverage/server',
            thresholds: {
                lines: 80,
                functions: 80,
                branches: 80,
                statements: 80,
            },
            provider: 'v8',
            reporter: ['text', 'html', 'cobertura', 'clover'],
            include: ['src/{block-io,metadata,package,rules,server,transfer}/**/*.ts'],
            exclude: [
                '**/*.spec.ts',
                '**/*.interface.ts',
                '**/*.enum.ts',
                '**/*.type.ts',
                '**/native.types.ts',
                '**/*.tokens.ts',
                '**/*.json',
                '**/index.ts',
                '**/*main.server.ts',
                '**/*server.ts',
                // They only put pieces together
                '**/main.ts',
                '**/start-background.function.ts',
                // Real connections: it is tried with a real browser
                '**/peers.class.ts',
                // Only browsers have what they use
                '**/{give-file.function,memory-store.class,private-store.class,private-store.worker}.ts',
            ],
        },
    },
});
