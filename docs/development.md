# Development

[← Vitral](../README.md) · **Development** · [Design (Spanish)](diseno.md) · [Deploy (Spanish)](despliegue.md)

To start it locally, see [Quick start](../README.md#quick-start).

## Scripts

| Script                      | What it does                                                                |
| --------------------------- | --------------------------------------------------------------------------- |
| `start`                     | Dev server with `.env`                                                      |
| `start:transfer`            | Builds and runs the transfer service                                        |
| `start:quic`                | Compiles and runs the transfer service of the app. Needs Rust               |
| `dev:up` / `dev:setup`      | PostgreSQL and Block IO, and the OAuth2 clients of Vitral                   |
| `grant-access -- <account>` | Creates the profiles in Keto, and that account administrates                |
| `add-application -- <name>` | Lets another application keep its files here ([how][applications])          |
| `build`                     | Contract, `dist/vitral` (browser and server), `dist/transfer` and the package |
| `build:package`             | `dist/package`: what other applications install as `@litline/vitral`        |
| `build:app`                 | Installers of the app in `dist/app`. Needs Docker                           |
| `start:prod`                | Runs the build                                                              |
| `test`                      | `test:server` (server, client and transfers, node) and `test:web` (Angular) |
| `test:coverage`             | Both with coverage, 80% thresholds                                          |
| `typecheck`                 | `tsc --noEmit`, including specs and mocks                                   |

[applications]: diseno.md#aplicaciones

## Layout

| Folder          | What it has                                                                                                    |
| --------------- | -------------------------------------------------------------------------------------------------------------- |
| `src/openapi/`  | Contract of the API. The types are generated from it                                                           |
| `src/package/`  | Client of the API, the only place that knows it (`@package`). With `transfer.ts`, it is `@litline/vitral`       |
| `src/rules/`    | In which folders a file is. The server and the browser use it                                                  |
| `src/metadata/` | What a file says about itself, and how to take its location out                                                |
| `src/server/`   | Express + Inversify, one folder per module                                                                     |
| `src/transfer/` | `browser/`, `service/`, the `protocol/` between them, and `app/`, for the page inside of the app               |
| `src/block-io/` | Client of Block IO                                                                                             |
| `src/ssr/`      | Angular with [Litline](https://github.com/litline/design), one folder per screen                               |
| `native/`       | Rust: the `app`, its transfer `service`, the `client` and `protocol` they share, and what is only of `android` |
| `mocks/`        | Fixtures of the specs (`@mocks/*`)                                                                             |
| `deploy/`       | Patches for the repository of the cluster                                                                      |

## The app

It loads the web of Vitral, so it only has to be updated when its Rust changes. The page gets no paths: only names,
sizes and an id for each file that the user chooses. Only the address of Vitral can use the commands of the app, and
anything else opens in the browser. Logging in too: the app never sees a password.

```bash
npm run start:quic                                   # with the server running
VITRAL_URL=http://localhost:4300 npm run build:app   # for this machine
npm run build:app                                    # for vitral.litline.dev
npm run build:app -- android                         # only one of them: linux, windows or android
```

**The window has no frame of the system.** The page draws its bar and says so with the command `frame`. When a page does
not say it in five seconds, because it did not load or it is from before this, the frame of the system comes back: the
window can always be closed. The first screen, in `native/app/ui`, draws its own.

In Android (14 or newer) the files are `content://` addresses instead of paths, and the transfers go on without the
screen. What is only of Android is a plugin of Tauri, `native/android`, in Kotlin. The project in `native/app/gen` is
generated each time: do not change it by hand. The APK needs a key: `sh scripts/android-key.sh` creates it, only once.

The tests of Rust, in `native/`: `cargo test`. The app itself is not in them because it needs the libraries of the
desktop.

## Release

Pushing to `main` in Forgejo runs the tests, and releases a version and its image from the commits
([Conventional Commits](https://www.conventionalcommits.org)). When `native/` has
changed, the job `app` builds the installers with the same script as here, `scripts/build-app.sh`, and publishes them in
the [releases of GitHub](https://github.com/litline/vitral/releases) (`scripts/release-app.mjs`).

The tag reaches GitHub through the mirror, and `.github/workflows/main.yml` publishes that version there: the package
`@litline/vitral` in npm, and the image in Docker Hub (`xutyxd/vitral`).

Vitral asks GitHub which ones there are and links them, if `INSTALLERS_REPOSITORY` says where. It never serves them.
