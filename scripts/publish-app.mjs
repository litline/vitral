/**
 * Publishes installers in Vitral, which offers them to everybody: in its first screen, in the settings and in the menu
 * of the account. Each one takes the place of the one before for the same system.
 *
 *   node scripts/publish-app.mjs dist/app/Vitral_1.4.0_*
 *
 * PUBLISH_CLIENT_ID and PUBLISH_CLIENT_SECRET: a client of Hydra with the scope `vitral.publish`. In the pipeline it is
 * the one that pushes the image, `ci-vitral`.
 */
import { createHash } from 'node:crypto';
import { createReadStream, openAsBlob } from 'node:fs';
import { basename } from 'node:path';
import { pipeline } from 'node:stream/promises';

const { PUBLISH_CLIENT_ID, PUBLISH_CLIENT_SECRET, VITRAL_URL = 'https://vitral.litline.dev' } = process.env;
const { origin } = new URL(VITRAL_URL);
const files = process.argv.slice(2);

if (!files.length || !PUBLISH_CLIENT_ID || !PUBLISH_CLIENT_SECRET) {
    throw new Error('Usage: PUBLISH_CLIENT_ID=... PUBLISH_CLIENT_SECRET=... node scripts/publish-app.mjs <installer>...');
}

const authorization = `Basic ${Buffer.from(`${PUBLISH_CLIENT_ID}:${PUBLISH_CLIENT_SECRET}`).toString('base64')}`;

for (const file of files) {
    const hash = createHash('sha256');
    await pipeline(createReadStream(file), hash);

    const response = await fetch(`${origin}/api/installers/${encodeURIComponent(basename(file))}`, {
        method: 'PUT',
        // The API only lets its own pages change anything
        headers: { authorization, origin, 'content-type': 'application/octet-stream' },
        body: await openAsBlob(file),
    });

    if (!response.ok) {
        throw new Error(`${file}: ${response.status} ${await response.text()}`);
    }

    const { sha256, size, url } = await response.json();

    if (sha256 !== hash.digest('hex')) {
        throw new Error(`${file}: it did not arrive as it was. Publish it again`);
    }

    console.log(`${origin}${url} (${size} bytes)`);
}
