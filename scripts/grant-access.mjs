/**
 * Prepares the profiles of Vitral in Keto and gives an account the one that administrates. Only for the first one: the
 * rest is done in Vitral, in Administration. It can be run again: it only writes what is missing.
 *
 *   npm run grant-access -- <email or username>
 *   npm run grant-access                          only the profiles
 *
 * A profile is `Role:vitral/<name>`. What it gives is in `Application:vitral` (enter, administrate) and in
 * `Resource:vitral/<area>` (docs/diseno.md, "Permisos"). Before there were two roles, `vitral-user` and `vitral-admin`:
 * whoever had them has now the profiles `user` and `admin`.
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

/** They are only a start: in Administration they can be changed and deleted, and there can be more */
const PROFILES = {
    user: { manage: ['uploads', 'sharing'] },
    'no-links': { manage: ['uploads'] },
    'read-only': {},
    moderation: { manage: ['links', 'claims'] },
    support: { manage: ['people'], view: ['storage'] },
    admin: { configure: true },
};
const LEGACY = { [`${application}-user`]: 'user', [`${application}-admin`]: 'admin' };

const [identifier] = process.argv.slice(2);

async function call(url, body) {
    const response = await fetch(url, {
        method: body ? 'PATCH' : 'GET',
        headers: { 'content-type': 'application/json' },
        body: body && JSON.stringify(body),
    });

    if (!response.ok) {
        throw new Error(`${url}: ${response.status} ${await response.text()}`);
    }

    return response.status === 204 ? undefined : response.json();
}

async function listAll(namespace) {
    const tuples = [];
    let page = '';

    do {
        const query = new URLSearchParams({ namespace, page_size: '500', page_token: page });
        const { relation_tuples = [], next_page_token } = await call(`${KETO_READ_URL}/relation-tuples?${query}`);

        tuples.push(...relation_tuples);
        page = next_page_token;
    } while (page);

    return tuples;
}

const profileRole = (name) => `${application}/${name}`;
const toRole = (name) => ({ namespace: 'Role', object: profileRole(name), relation: '' });
const same = (tuple) => {
    const { namespace, object, relation, subject_id, subject_set: set } = tuple;

    return JSON.stringify([namespace, object, relation, subject_id ?? [set.namespace, set.object, set.relation ?? '']]);
};

function gives(name) {
    const { configure, manage = [], view = [] } = PROFILES[name];
    const resource = (level) => (area) => ({
        namespace: 'Resource',
        object: `${application}/${area}`,
        relation: `${level}_role`,
        subject_set: toRole(name),
    });
    const app = (permission) => ({
        namespace: 'Application',
        object: application,
        relation: `app.${permission}`,
        subject_set: toRole(name),
    });

    return [
        app('use'),
        ...(configure ? [app('configure')] : []),
        ...manage.map(resource('editors')),
        ...view.map(resource('viewers')),
    ];
}

let identity;

if (identifier) {
    const params = new URLSearchParams({ credentials_identifier: identifier });
    const identities = await call(`${KRATOS_ADMIN_URL}/admin/identities?${params}`);

    if (identities.length !== 1) {
        console.error(`There is no account "${identifier}". Create it at Bia, in /registration`);
        process.exit(1);
    }

    identity = identities[0].id;
}

const all = (await Promise.all(['Application', 'Resource', 'Role'].map(listAll))).flat();
const roleOf = ({ subject_set: set }) => (set?.namespace === 'Role' ? set.object : undefined);
const legacyMembers = all.filter(({ namespace, object }) => namespace === 'Role' && object in LEGACY);
const legacy = [
    ...legacyMembers,
    ...all.filter(
        (tuple) => tuple.namespace === 'Application' && tuple.object === application && roleOf(tuple) in LEGACY,
    ),
];
// The ones that somebody has deleted on purpose do not come back
const first = !all.some((tuple) => roleOf(tuple)?.startsWith(`${application}/`));
const wanted = [
    ...(first ? Object.keys(PROFILES) : ['admin']).flatMap(gives),
    ...legacyMembers.map((tuple) => ({ ...tuple, object: profileRole(LEGACY[tuple.object]) })),
    ...(identity
        ? [{ namespace: 'Role', object: profileRole('admin'), relation: 'members_user', subject_id: identity }]
        : []),
];
const there = new Set(all.map(same));
const missing = [...new Map(wanted.map((tuple) => [same(tuple), tuple])).entries()]
    .filter(([key]) => !there.has(key))
    .map(([, tuple]) => tuple);
const patch = [
    ...missing.map((tuple) => ({ action: 'insert', relation_tuple: tuple })),
    ...legacy.map((tuple) => ({ action: 'delete', relation_tuple: tuple })),
];

// All or nothing: nobody is left out in the middle
if (patch.length) {
    await call(`${KETO_WRITE_URL}/admin/relation-tuples`, patch);
}

console.log(`Keto: ${missing.length} added, ${legacy.length} of the old roles removed`);

if (identifier) {
    console.log(`${identifier} administrates ${application}`);
}
