/**
 * Builds the installers of the last version and publishes them in the releases of GitHub, where Vitral finds them. They
 * are not in Vitral because its downloads would go through the tunnel of Cloudflare, which is not for that.
 *
 * Only for the systems that need it: the app loads the web, so it only changes when `native/` does. It compares with what
 * GitHub has, and not with the version before: what fails once is done with the next version.
 *
 * Only for the pipeline (.forgejo/workflows/main.yml), after the release.
 *
 * INSTALLERS_REPOSITORY: `owner/name` in GitHub, the mirror of this one. GH_TOKEN: it can write its contents.
 * ANDROID_KEYSTORE (in base64) and ANDROID_KEYSTORE_PASSWORD: the key that signs the app of Android, which is left out
 * without them.
 */
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

const { ANDROID_KEYSTORE, ANDROID_KEYSTORE_PASSWORD, GH_TOKEN, INSTALLERS_REPOSITORY, ...env } = process.env;
const FORMATS = { windows: ['exe'], linux: ['deb', 'AppImage'], android: ['apk'] };
/** Forgejo sends each tag to GitHub in a moment */
const MIRRORED_IN = 10 * 60_000;
const TRIES = 4;

if (!GH_TOKEN || !INSTALLERS_REPOSITORY) {
    throw new Error('GH_TOKEN and INSTALLERS_REPOSITORY are needed');
}

// Not GITHUB_API_URL: in Forgejo Actions it is the one of Forgejo
const repository = `${env.GH_API_URL ?? 'https://api.github.com'}/repos/${INSTALLERS_REPOSITORY}`;
const tag = execFileSync('git', ['describe', '--tags', '--abbrev=0', '--match', 'v*'], { encoding: 'utf8' }).trim();
const version = tag.slice(1);

/** The network fails, and GitHub too. What it refuses is not asked again */
async function insist(action) {
    for (let left = TRIES - 1; ; left--) {
        try {
            return await action();
        } catch (error) {
            // A TypeError is what `fetch` gives when there was no answer
            if (!left || !(error instanceof TypeError || error.status >= 500)) {
                throw error;
            }

            console.warn(`${error.cause ?? error.message}. Trying again`);
            await sleep(10_000);
        }
    }
}

/**
 * Without blocking: it takes many minutes, and meanwhile Node has to close the connections with GitHub. Otherwise, the
 * next request goes through one that is already dead
 */
async function build(system) {
    const [code] = await once(spawn('sh', ['scripts/build-app.sh', version, system], { env, stdio: 'inherit' }), 'exit');

    if (code !== 0) {
        throw new Error(`The app for ${system} was not built`);
    }
}

/** `undefined` when it does not exist */
async function github(url, { headers, ...options } = {}) {
    const response = await fetch(url, {
        ...options,
        headers: {
            accept: 'application/vnd.github+json',
            authorization: `Bearer ${GH_TOKEN.trim()}`,
            'x-github-api-version': '2022-11-28',
            ...headers,
        },
    });

    if (response.status === 404 && !options.method) {
        return undefined;
    }

    if (!response.ok) {
        const message = `${options.method ?? 'GET'} ${url}: ${response.status} ${await response.text()}`;

        throw Object.assign(new Error(message), { status: response.status });
    }

    return response.status === 204 ? undefined : response.json();
}

/** Whether the app of that tag is the same as the one of this. Not when git does not know it */
const same = (other) => spawnSync('git', ['diff', '--quiet', other, tag, '--', 'native']).status === 0;

/** GitHub would create the tag by itself, in another commit */
async function mirrored() {
    for (const end = Date.now() + MIRRORED_IN; Date.now() < end; await sleep(15_000)) {
        if (await github(`${repository}/git/ref/tags/${tag}`)) {
            return;
        }
    }

    throw new Error(`${INSTALLERS_REPOSITORY} does not have the tag ${tag}: look at its mirror in Forgejo`);
}

async function release() {
    const found = await github(`${repository}/releases/tags/${tag}`);

    if (found) {
        return found;
    }

    await mirrored();

    return github(`${repository}/releases`, {
        method: 'POST',
        body: JSON.stringify({ tag_name: tag, name: tag, body: 'The app of Vitral for Windows, Linux and Android.' }),
    });
}

async function publish(name) {
    const { assets, upload_url } = await release();
    const content = readFileSync(join('dist/app', name));
    // From another try, whole or not
    const before = assets.find((asset) => asset.name === name);

    if (before) {
        await github(`${repository}/releases/assets/${before.id}`, { method: 'DELETE' });
    }

    const { browser_download_url, digest } = await github(`${upload_url.replace(/\{.*$/, '')}?name=${name}`, {
        method: 'POST',
        headers: {
            // Android only opens what says that it is an application
            'content-type': name.endsWith('.apk')
                ? 'application/vnd.android.package-archive'
                : 'application/octet-stream',
        },
        body: content,
    });

    if (digest && digest !== `sha256:${createHash('sha256').update(content).digest('hex')}`) {
        throw new Error(`${name} did not arrive as it was. Run this job again`);
    }

    console.log(`${browser_download_url} (${content.length} bytes)`);
}

const releases = await insist(() => github(`${repository}/releases?per_page=100`));

if (!releases) {
    throw new Error(`The token can not see ${INSTALLERS_REPOSITORY}`);
}

const published = (format) =>
    releases.some(
        ({ assets, tag_name }) =>
            assets.some(({ name, state }) => state === 'uploaded' && name.endsWith(`.${format}`)) && same(tag_name),
    );
const pending = Object.keys(FORMATS).filter((system) => !FORMATS[system].every(published));
const systems = pending.filter((system) => system !== 'android' || ANDROID_KEYSTORE);

if (pending.length > systems.length) {
    console.warn('Android is left out: there is no key to sign it (docs/despliegue.md)');
}

if (!systems.length) {
    console.log(`Nothing to build: the app of ${version} is already in ${INSTALLERS_REPOSITORY}`);
    process.exit();
}

if (systems.includes('android')) {
    const folder = mkdtempSync(join(tmpdir(), 'android-'));
    env.ANDROID_KEY = join(folder, 'android.jks');
    writeFileSync(env.ANDROID_KEY, Buffer.from(ANDROID_KEYSTORE, 'base64'), { mode: 0o600 });
    writeFileSync(join(folder, 'android.pass'), ANDROID_KEYSTORE_PASSWORD ?? '', { mode: 0o600 });
}

// One after the other, because BuildKit has 4 GB of memory, and each one is published when it is ready
for (const system of systems) {
    console.log(`\n${system} ${version}`);
    await build(system);

    const files = readdirSync('dist/app').filter(
        (name) => name.startsWith(`Vitral_${version}_`) && FORMATS[system].some((format) => name.endsWith(`.${format}`)),
    );

    for (const name of files) {
        await insist(() => publish(name));
    }
}
