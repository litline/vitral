# Vitral

Files that are not kept *in* folders: they have tags, and folders are rules over those tags ("in A, not in B").
A stained glass window is made of coloured pieces, and the light makes the picture.

The design, with what was measured to decide it, is in [docs/diseno.md](docs/diseno.md) (in Spanish).

## Quick start

Needs Node 24.

```bash
cp .env.example .env
npm install
npm start                  # http://localhost:4200
```

| Script         | What it does                                                        |
| -------------- | ------------------------------------------------------------------- |
| `start`        | Dev server with `.env`                                              |
| `build`        | Contract + `dist/vitral` (browser and server)                       |
| `start:prod`   | Runs the build                                                      |
| `test`         | `test:server` (server and client, node) and `test:web` (Angular)    |
| `test:coverage`| Both with coverage, 80% thresholds                                  |
| `typecheck`    | `tsc --noEmit`, including specs and mocks                           |

| Folder         | What it has                                                         |
| -------------- | ------------------------------------------------------------------- |
| `src/openapi/` | Contract of the API. The types are generated from it                |
| `src/package/` | Client of the API, the only place that knows it (`@package`)        |
| `src/server/`  | Express + Inversify, one folder per module                          |
| `src/ssr/`     | Angular with [Shell 84](https://github.com/xutyxd/shell-84)         |
| `mocks/`       | Fixtures of the specs (`@mocks/*`)                                  |
| `pruebas/`     | Tests of risk made before the code: P2P and saving large files      |
