/**
 * Creates the OAuth2 clients of Vitral in the Ory of Bia (`npm run ory:up` there): the one of the web, and the one that
 * publishes the installers of the app. Only for this machine: in the cluster they are manifests.
 *
 *   npm run dev:setup
 */
const {
    HYDRA_ADMIN_URL = 'http://localhost:4445',
    OAUTH_CLIENT_ID,
    OAUTH_CLIENT_SECRET,
    PUBLIC_URL,
    PUBLISH_CLIENT_ID,
    PUBLISH_CLIENT_SECRET,
} = process.env;

async function create(client) {
    await fetch(`${HYDRA_ADMIN_URL}/admin/clients/${client.client_id}`, { method: 'DELETE' });

    const response = await fetch(`${HYDRA_ADMIN_URL}/admin/clients`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ ...client, token_endpoint_auth_method: 'client_secret_basic' }),
    });

    if (!response.ok) {
        throw new Error(`Hydra: ${response.status} ${await response.text()}`);
    }

    console.log(`OAuth2 client "${client.client_id}" ready`);
}

await create({
    client_id: OAUTH_CLIENT_ID,
    client_secret: OAUTH_CLIENT_SECRET,
    client_name: 'Vitral',
    grant_types: ['authorization_code', 'refresh_token'],
    response_types: ['code'],
    scope: 'openid offline_access email profile',
    redirect_uris: [`${PUBLIC_URL}/auth/callback`],
    post_logout_redirect_uris: [`${PUBLIC_URL}/`],
    skip_consent: true,
    skip_logout_consent: true,
});

if (PUBLISH_CLIENT_ID) {
    await create({
        client_id: PUBLISH_CLIENT_ID,
        client_secret: PUBLISH_CLIENT_SECRET,
        client_name: PUBLISH_CLIENT_ID,
        grant_types: ['client_credentials'],
        response_types: ['token'],
        scope: 'vitral.publish',
    });
}
