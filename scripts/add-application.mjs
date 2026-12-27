/**
 * Lets another application keep its files in Vitral: creates its client in Hydra (`client_credentials`) and gives it a
 * profile in Keto, as `ServiceAccount:<client>`. It can be run again: a client that exists is left as it is.
 *
 *   npm run add-application -- <client> [profile]
 *
 * For development. In the cluster it is declared in the manifests (docs/despliegue.md, "Dar de alta otra aplicación").
 *
 * The profile is `no-links` unless it is said: enter and upload (`npm run grant-access` creates it). An application never
 * administrates, whatever it has (docs/diseno.md, "Aplicaciones"). To take the access away, delete the tuple in Bia.
 *
 * Hydra makes the secret, and it is only shown now. To choose it, CLIENT_SECRET.
 *
 * It uses the private APIs of Hydra and Keto: locally the ones of Bia, and in the cluster through
 * `kubectl port-forward` (docs/despliegue.md).
 */
const {
    HYDRA_ADMIN_URL = 'http://localhost:4445',
    KETO_READ_URL = 'http://localhost:4466',
    KETO_WRITE_URL = 'http://localhost:4467',
    KETO_APPLICATION: application = 'vitral',
    CLIENT_SECRET,
} = process.env;

const [client, profile = 'no-links'] = process.argv.slice(2);

if (!/^[a-z0-9][a-z0-9-]{0,62}$/.test(client ?? '') || !/^[a-z0-9][a-z0-9-]{0,62}$/.test(profile)) {
    console.error('Usage: npm run add-application -- <client> [profile]');
    process.exit(1);
}

async function call(url, method = 'GET', body) {
    const response = await fetch(url, {
        method,
        headers: { 'content-type': 'application/json' },
        body: body && JSON.stringify(body),
    });

    if (response.status === 404) {
        return undefined;
    }

    if (!response.ok) {
        throw new Error(`${url}: ${response.status} ${await response.text()}`);
    }

    return response.json();
}

const role = `${application}/${profile}`;
const gives = await call(
    `${KETO_READ_URL}/relation-tuples?${new URLSearchParams({
        namespace: 'Application',
        object: application,
        'subject_set.namespace': 'Role',
        'subject_set.object': role,
        'subject_set.relation': '',
    })}`,
);

// Before creating anything
if (!gives?.relation_tuples?.length) {
    console.error(`No profile "${profile}" lets enter. Run "npm run grant-access", or choose another one`);
    process.exit(1);
}

const known = await call(`${HYDRA_ADMIN_URL}/admin/clients/${client}`);

if (!known) {
    const { client_secret: secret } = await call(`${HYDRA_ADMIN_URL}/admin/clients`, 'POST', {
        client_id: client,
        client_name: client,
        ...(CLIENT_SECRET && { client_secret: CLIENT_SECRET }),
        grant_types: ['client_credentials'],
        response_types: [],
        scope: '',
        audience: [application],
        // So Vitral can check them with the public keys of Hydra
        access_token_strategy: 'jwt',
        token_endpoint_auth_method: 'client_secret_basic',
    });

    console.log(`Client "${client}" created in Hydra`);
    console.log(CLIENT_SECRET ? 'Its secret is CLIENT_SECRET' : `Its secret, that is not shown again: ${secret}`);
} else if (
    known.access_token_strategy !== 'jwt' ||
    !known.audience?.includes(application) ||
    !known.grant_types?.includes('client_credentials')
) {
    console.error(
        `There is already a client "${client}", and it is of no use for this: it needs client_credentials, ` +
            `access_token_strategy "jwt" and "${application}" in its audience`,
    );
    process.exit(1);
}

const member = { namespace: 'Role', object: role, relation: 'members_user' };
const account = { namespace: 'ServiceAccount', object: client, relation: '' };
const subject = Object.entries(account).map(([name, value]) => [`subject_set.${name}`, value]);
const written = await call(
    `${KETO_READ_URL}/relation-tuples?${new URLSearchParams([...Object.entries(member), ...subject])}`,
);

// Keto would write it twice
if (!written?.relation_tuples?.length) {
    await call(`${KETO_WRITE_URL}/admin/relation-tuples`, 'PUT', { ...member, subject_set: account });
}

console.log(`${client} enters in ${application} with the profile "${profile}"`);
