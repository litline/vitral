/**
 * Builds and publishes the installers of the last version, only for the systems that need it: the app loads the web, so
 * it only changes when `native/` does. Only for the pipeline (.forgejo/workflows/main.yml), after the release.
 *
 * It compares with what Vitral offers, and not with the version before: what fails once is done with the next version.
 *
 * PUBLISH_CLIENT_ID and PUBLISH_CLIENT_SECRET: scripts/publish-app.mjs. ANDROID_KEYSTORE (in base64) and
 * ANDROID_KEYSTORE_PASSWORD: the key that signs the app of Android, which is left out without them.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

const { ANDROID_KEYSTORE, ANDROID_KEYSTORE_PASSWORD, ...env } = process.env;
const FORMATS = {
    windows: ['exe'],
    linux: ['deb', 'AppImage'],
    android: ['apk'],
};
/** Flux takes a few minutes to deploy a version */
const DEPLOYED_IN = 30 * 60_000;

const { origin } = new URL(env.VITRAL_URL ?? 'https://vitral.litline.dev');
const tag = execFileSync('git', ['describe', '--tags', '--abbrev=0', '--match', 'v*'], { encoding: 'utf8' }).trim();
const version = tag.slice(1);

/** What Vitral offers. Nothing when the version that is deployed is from before the installers */
async function published() {
    const response = await fetch(`${origin}/api/installers`);

    if (response.status !== 404 && !response.ok) {
        throw new Error(`${origin}/api/installers: ${response.status}`);
    }

    return response.ok ? response.json() : [];
}

/** Whether the app of that version is the same as the one of this. Not when git does not know that version */
const same = (other) => spawnSync('git', ['diff', '--quiet', `v${other}`, tag, '--', 'native']).status === 0;

/** The version that publishes them has to be deployed: the first one that can is this one */
async function deployed() {
    for (const end = Date.now() + DEPLOYED_IN; Date.now() < end; await sleep(15_000)) {
        const health = await fetch(`${origin}/health-check`)
            .then((response) => response.json())
            .catch(() => undefined);

        if (health?.version?.localeCompare(version, 'en', { numeric: true }) >= 0) {
            return;
        }
    }

    throw new Error(`${origin} does not have the version ${version} yet. Run this job again when it does`);
}

const offered = await published();
const pending = Object.keys(FORMATS).filter(
    (system) => !FORMATS[system].every((format) => offered.some((one) => one.format === format && same(one.version))),
);
const systems = pending.filter((system) => system !== 'android' || ANDROID_KEYSTORE);

if (pending.length > systems.length) {
    console.warn('Android is left out: there is no key to sign it (docs/despliegue.md)');
}

if (!systems.length) {
    console.log(`Nothing to build: the app of ${version} is the one that ${origin} offers`);
    process.exit();
}

if (systems.includes('android')) {
    const folder = mkdtempSync(join(tmpdir(), 'android-'));
    env.ANDROID_KEY = join(folder, 'android.jks');
    writeFileSync(env.ANDROID_KEY, Buffer.from(ANDROID_KEYSTORE, 'base64'), {
        mode: 0o600,
    });
    writeFileSync(join(folder, 'android.pass'), ANDROID_KEYSTORE_PASSWORD ?? '', {
        mode: 0o600,
    });
}

// One after the other, because BuildKit has 4 GB of memory, and each one is published when it is ready
for (const system of systems) {
    console.log(`\n${system} ${version}`);
    execFileSync('sh', ['scripts/build-app.sh', version, system], {
        env,
        stdio: 'inherit',
    });
    await deployed();

    const files = readdirSync('dist/app').filter(
        (name) =>
            name.startsWith(`Vitral_${version}_`) && FORMATS[system].some((format) => name.endsWith(`.${format}`)),
    );
    execFileSync('node', ['scripts/publish-app.mjs', ...files.map((name) => join('dist/app', name))], {
        env,
        stdio: 'inherit',
    });
}
