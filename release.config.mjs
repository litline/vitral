/**
 * semantic-release (.forgejo/workflows/main.yml): the version comes from the commits since the last one
 * (Conventional Commits). It publishes the image of the cluster (registry.xuty.dev/vitral), the tag and the release
 * of Forgejo, with its notes. The tag reaches GitHub through the mirror, and .github/workflows/main.yml publishes that
 * version to npm (@litline/vitral) and Docker Hub (xutyxd/vitral).
 */
export default {
    branches: ['main'],
    plugins: [
        '@semantic-release/commit-analyzer',
        '@semantic-release/release-notes-generator',
        [
            '@semantic-release/exec',
            {
                // The image is pushed before the tag exists: if it fails there is no version anywhere
                prepareCmd: [
                    'node scripts/sync-version.mjs ${nextRelease.version} package.json src/package/package.json src/openapi/definition.json',
                    'npm run build',
                    'sh scripts/push-image.sh ${nextRelease.version}',
                ].join(' && '),
            },
        ],
        './scripts/forgejo-release.mjs',
    ],
};
