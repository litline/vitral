/**
 * Gives an account permission to enter Vitral and to administrate it. Only for the first one: the rest is done in
 * Vitral, in Administration.
 *
 *   npm run grant-access -- <email or username>
 *
 *   Application:vitral#app.use        <- Role:vitral-user
 *   Application:vitral#app.configure  <- Role:vitral-admin
 *
 * It uses the private APIs of Kratos and Keto: locally the ones of Bia, and in the cluster through
 * `kubectl port-forward` (docs/despliegue.md).
 */
const {
    KRATOS_ADMIN_URL = 'http://localhost:4434',
    KETO_READ_URL = 'http://localhost:4466',
    KETO_WRITE_URL = 'http://localhost:4467',
    KETO_APPLICATION: application = 'vitral',
} = process.env;

const [identifier] = process.argv.slice(2);

if (!identifier) {
    console.error('Usage: npm run grant-access -- <email or username>');
    process.exit(1);
}

async function call(url, body) {
    const response = await fetch(url, {
        method: body ? 'PUT' : 'GET',
        headers: { 'content-type': 'application/json' },
        body: body && JSON.stringify(body),
    });

    if (!response.ok) {
        throw new Error(`${url}: ${response.status} ${await response.text()}`);
    }

    return response.json();
}

/** Keto lets the same tuple be written twice */
async function relate(tuple) {
    const { subject_set, ...rest } = tuple;
    const subject = Object.entries(subject_set ?? {}).map(([key, value]) => [`subject_set.${key}`, value]);
    const query = new URLSearchParams([...Object.entries(rest), ...subject]);
    const { relation_tuples } = await call(`${KETO_READ_URL}/relation-tuples?${query}`);

    if (!relation_tuples.length) {
        await call(`${KETO_WRITE_URL}/admin/relation-tuples`, tuple);
    }
}

const params = new URLSearchParams({ credentials_identifier: identifier });
const identities = await call(`${KRATOS_ADMIN_URL}/admin/identities?${params}`);

if (identities.length !== 1) {
    console.error(`There is no account "${identifier}". Create it at Bia, in /registration`);
    process.exit(1);
}

for (const [permission, role] of [
    ['use', `${application}-user`],
    ['configure', `${application}-admin`],
]) {
    await relate({
        namespace: 'Application',
        object: application,
        relation: `app.${permission}`,
        subject_set: { namespace: 'Role', object: role, relation: '' },
    });
    await relate({ namespace: 'Role', object: role, relation: 'members_user', subject_id: identities[0].id });
    console.log(`${identifier} is ${role}`);
}
