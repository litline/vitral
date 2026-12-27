/**
 * Builds what other applications install as @litline/vitral (`src/package`).
 *   dist/package/index.js        client of the API. ESM, without its dependencies
 *   dist/package/transfer.js     direct transfers, for the browser. What reads the files is loaded when it is needed
 *   dist/package/types           declarations, with the ones of the contract
 *   dist/package/package.json    the published one, with the versions of the dependencies that Vitral has
 *   dist/package/README.md       the page of the package in npm
 *   dist/package/LICENSE
 */
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, globSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { build } from 'esbuild';

const OUT = 'dist/package';
const read = (file) => JSON.parse(readFileSync(file, 'utf8'));

rmSync(OUT, { recursive: true, force: true });

await build({
    entryPoints: ['src/package/index.ts', 'src/package/transfer.ts'],
    outdir: OUT,
    bundle: true,
    splitting: true,
    format: 'esm',
    platform: 'neutral',
    target: 'es2022',
    packages: 'external',
    sourcemap: true,
});

execFileSync('tsc', ['-p', 'tsconfig.package.json'], { stdio: 'inherit' });
// tsc does not copy declarations
cpSync('src/openapi/specification.d.ts', `${OUT}/types/openapi/specification.d.ts`);

// Projects with `moduleResolution: nodenext` need the whole path in relative imports
for (const file of globSync(`${OUT}/types/**/*.d.ts`)) {
    const types = readFileSync(file, 'utf8');
    const whole = (path) => (existsSync(join(dirname(file), path)) ? `${path}/index.js` : `${path}.js`);
    writeFileSync(
        file,
        types.replace(
            /(from |import\()(['"])(\.[^'"]+)\2/g,
            (_, start, quote, path) => start + quote + whole(path) + quote,
        ),
    );
}

const { dependencies } = read('package.json');
const published = read('src/package/package.json');

for (const name of Object.keys(published.dependencies)) {
    published.dependencies[name] = dependencies[name];
}

writeFileSync(`${OUT}/package.json`, `${JSON.stringify(published, null, 4)}\n`);
cpSync('src/package/README.md', `${OUT}/README.md`);
cpSync('LICENSE', `${OUT}/LICENSE`);

console.log(`Package built in ${OUT}`);
