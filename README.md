# Vitral

Files that are not kept *in* folders: they have tags, and folders are rules over those tags ("in A, not in B").
A stained glass window is made of coloured pieces, and the light makes the picture.

- **Files go directly** between the browser and the server (WebRTC), in parts, several at once. They never go through
  the tunnel, and no port has to be open.
- **There is an app, for Linux and Windows.** It is the same web in a window, with QUIC instead of WebRTC: much faster
  when there is distance or losses, and it saves straight to the disk.
- **Interrupted transfers go on** where they were: the network, the server, a part that fails or a closed page.
- **Folders arrive classified.** The browser reads what each file says about itself, offers tags for it, and can take out
  where it was made before uploading.
- **Accounts and permissions** are the ones of Ory, through [Bia](https://github.com/xutyxd/bia). The bytes live in
  Block IO.
- **Folders keep nothing.** Changing the tags of a file changes the folders it is in, and what is deleted waits 30 days
  in the trash.

The design, with what was measured to decide it, is in
[docs/diseno.md](docs/diseno.md), and how to deploy it in [docs/despliegue.md](docs/despliegue.md) (both in Spanish).

## Quick start

Needs Node 24, Docker, and the repositories of Bia and Block IO.

1. In Bia: `ALLOWED_ORIGINS=http://localhost:4300` in its `.env`, `npm run ory:up`, and start it (port 4200).
   Create an account there, in `/registration`.
2. Here:

```bash
cp .env.example .env
npm install
npm run dev:up                            # PostgreSQL and Block IO. BLOCK_IO_FOLDER says where its repository is
npm run dev:setup                         # OAuth2 client of Vitral
npm run grant-access -- you@example.com   # that account can enter and administrate
npm start                                 # http://localhost:4300
npm run start:transfer                    # in another terminal: without it nothing is uploaded or downloaded
```

| Script          | What it does                                                        |
| --------------- | ------------------------------------------------------------------- |
| `start`         | Dev server with `.env`                                              |
| `start:transfer`| Builds and runs the transfer service                                |
| `build`         | Contract, `dist/vitral` (browser and server) and `dist/transfer`    |
| `start:prod`    | Runs the build                                                      |
| `start:quic`    | Compiles and runs the transfer service of the app. Needs Rust       |
| `build:app`     | Installers of the app in `dist/app`. Needs Docker                   |
| `test`          | `test:server` (server, client and transfers, node) and `test:web` (Angular) |
| `test:coverage` | Both with coverage, 80% thresholds                                  |
| `typecheck`     | `tsc --noEmit`, including specs and mocks                           |

| Folder          | What it has                                                         |
| --------------- | ------------------------------------------------------------------- |
| `src/openapi/`  | Contract of the API. The types are generated from it                |
| `src/package/`  | Client of the API, the only place that knows it (`@package`)        |
| `src/rules/`    | In which folders a file is. The server and the browser use it       |
| `src/metadata/` | What a file says about itself, and how to take its location out     |
| `src/server/`   | Express + Inversify, one folder per module                          |
| `src/transfer/` | `browser/`, `service/`, the `protocol/` between them, and `app/`, for the page inside of the app |
| `native/`       | Rust: the `app`, its transfer `service`, the `client` and `protocol` they share, and what is only of `android` |
| `src/block-io/` | Client of Block IO                                                  |
| `src/ssr/`      | Angular with [Lucernario](https://github.com/xutyxd/lucernario)     |
| `mocks/`        | Fixtures of the specs (`@mocks/*`)                                  |
| `deploy/`       | Patch for the repository of the cluster                             |

## The app

It loads the web of Vitral, so it only has to be updated when its Rust changes. The page gets no paths: only names, sizes
and an id for each file that the user chooses. Only the address of Vitral can use the commands of the app, and anything
else opens in the browser. Logging in too: the app never sees a password.

```bash
npm run start:quic                                             # with the server running
VITRAL_URL=http://localhost:4300 npm run build:app             # for this machine
npm run build:app                                              # for vitral.xuty.dev
npm run build:app -- android                                   # only one of them: linux, windows or android
```

In Android (14 or newer) the files are `content://` addresses instead of paths, and the transfers go on without the
screen. What is only of Android is a plugin of Tauri, `native/android`, in Kotlin. The project in `native/app/gen` is
generated each time: do not change it by hand. The APK needs a key: `sh scripts/android-key.sh` creates it, only once.

The tests of Rust, in `native/`: `cargo test`. The app itself is not in them because it needs the libraries of the desktop.

Pushing to `main` in Forgejo runs the tests, and releases a version and its image from the commits
([Conventional Commits](https://www.conventionalcommits.org)).
