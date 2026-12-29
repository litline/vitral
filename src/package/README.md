# @litline/vitral

Typed client of the API of [Vitral](https://github.com/litline/vitral), files with tags and folders that are rules over them, and its direct transfers for the browser. Plain TypeScript: it works with any framework.

```bash
npm install @litline/vitral
```

## The API

```ts
import { VitralApiClient, VitralApiError } from '@litline/vitral';

const vitral = new VitralApiClient('https://vitral.example.com');
const { folders } = await vitral.folders.list();
const { data, next } = await vitral.files.list({ folder: folders[0].id });
```

- **From the browser** the session cookie goes on its own. The origin of the frontend has to be in `ALLOWED_ORIGINS`.
- **From a server**, for who is using it, pass its cookie: `new VitralApiClient(url, { cookie })`.
- Every call rejects with `VitralApiError` (`status`, `code`, `reason`) when the answer is not a 2xx.

## Another application over Vitral

An application can keep its own files in Vitral. It enters from its server, with a token of Hydra (`client_credentials`), and it never sees the files of a person. How to register it: [Aplicaciones](https://github.com/litline/vitral/blob/main/docs/diseno.md#aplicaciones).

```ts
const vitral = new VitralApiClient('https://vitral.example.com', { token: () => hydraToken() });

// What is in a folder and also has a tag, without saving anything
await vitral.files.search({ rule: { all: [{ any: [{ folder }] }, { any: [{ tag }] }], none: [] } });

// How much it can keep, and how much still fits
const { limit, used, free } = await vitral.quota();

// For someone who uses the application. Any name of letters, numbers, `-` and `_`, without personal data
const forAna = vitral.onBehalfOf('8f14e45f');
const { sdp } = await forAna.connections.connect(offer);
const { token, partSize } = await forAna.files.download(file, 64 * 1024);
```

A permission is only of use in the connections of the same person, and for 5 minutes.

## Transfers

The bytes never go through the API: they come from the transfer service, straight to the browser (WebRTC).

```ts
import { partLength, RtcConnection } from '@litline/vitral/transfer';

// `api` is your own server, that asks Vitral
const connection = await RtcConnection.open(stunUrls, (sdp) => api.connect(sdp));
const part = await connection.get({ token, part: 0, onBytes: () => {} }, partLength(size, partSize, 0));
```

Some networks, mostly of phones, give each call another port, and nothing opens. With `new Doors()` as the third argument, always the same one, it also opens from them.

`PartQueue` shares a few connections among many files and tries again what fails. `UploadTransfer` uploads a file with it, and goes on where it was. `new Pace(4)` limits how many connections it opens.

## License

[MIT](https://github.com/litline/vitral/blob/main/LICENSE)
