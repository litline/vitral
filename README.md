# Vitral

<p align="center">
  <a href="https://github.com/litline/vitral">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="assets/hero-dark.svg">
      <img alt="Vitral: your files, sent straight to your own server. A video arrives through a line, the logo lights up and the file is in three folders" src="assets/hero-light.svg" width="100%">
    </picture>
  </a>
</p>

<p align="center">
  <a href="LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-12a066?style=flat-square&labelColor=161717"></a>
  <img alt="Web, Linux, Windows and Android" src="https://img.shields.io/badge/web%20%C2%B7%20linux%20%C2%B7%20windows%20%C2%B7%20android-1787c4?style=flat-square">
  <img alt="Transfers through WebRTC and QUIC" src="https://img.shields.io/badge/transfers-WebRTC%20%C2%B7%20QUIC-e8641b?style=flat-square&labelColor=161717">
</p>

<p align="center">
  <a href="https://litline.dev/en/vitral/"><b>Website</b></a> ·
  <a href="#quick-start"><b>Quick start</b></a> ·
  <a href="#how-it-fits"><b>How it fits</b></a> ·
  <a href="docs/development.md"><b>Development</b></a> ·
  <a href="docs/diseno.md"><b>Design</b></a> ·
  <a href="docs/despliegue.md"><b>Deploy</b></a>
</p>

**Vitral** keeps your files on your own server, and not *in* folders: files have tags, and folders are rules over those
tags ("in A, not in B"). They travel directly between your device and the server, however big they are, and go on where
they were when something fails. Angular SSR on top of Express, dressed with [Litline](https://github.com/litline/design).

> A *vitral* is a stained glass window: pieces of coloured glass, and the light makes the picture. The colours are the tags.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/screens/files-dark.webp">
    <img alt="The files of Vitral: a menu, the folders with a line for each tag of their rule, and the files that are in none of them" src="assets/screens/files-light.webp" width="100%">
  </picture>
  <br><b>Files</b>: each folder shows its rule, one line per tag
</p>

<table>
  <tr>
    <td width="50%">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="assets/screens/transfers-dark.webp">
        <img alt="Transfers that are moving, waiting, paused and finished, with their speed" src="assets/screens/transfers-light.webp">
      </picture>
      <p align="center"><b>Transfers</b>: what moves, what waits and what ended</p>
    </td>
    <td width="50%">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="assets/screens/details-dark.webp">
        <img alt="Details of a photo beside the list: tags, folders, description and camera" src="assets/screens/details-light.webp">
      </picture>
      <p align="center"><b>Details</b>: beside the list, with what the file says about itself</p>
    </td>
  </tr>
  <tr>
    <td width="50%">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="assets/screens/folder-dark.webp">
        <img alt="Editor of the rule of a folder: the tags it takes and the ones it leaves out" src="assets/screens/folder-light.webp">
      </picture>
      <p align="center"><b>Folders</b>: the tags it takes, and the ones it leaves out</p>
    </td>
    <td width="50%">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="assets/screens/settings-dark.webp">
        <img alt="Settings: language, theme, space, privacy and the app" src="assets/screens/settings-light.webp">
      </picture>
      <p align="center"><b>Settings</b>: language, theme, space and privacy</p>
    </td>
  </tr>
</table>

## Features

- **Straight to your server.** Files go between the browser and the server through WebRTC, in parts, several at once.
  They never go through the tunnel, and no port has to be open.
- **Interrupted transfers go on.** The network, the server, a part that fails or a closed page: they continue where they
  were.
- **An app for Linux, Windows and Android.** The same web in a window of its own, with QUIC instead of WebRTC: much
  faster when there is distance or losses, and it saves straight to the disk.
- **Folders arrive classified.** The browser reads what each file says about itself, offers tags for it, and can take out
  where a photo was made before uploading it.
- **Folders keep nothing.** Changing the tags of a file changes the folders it is in, and what is deleted waits 30 days
  in the trash.
- **Links that show only what you chose.** Anyone can open them without an account, and what you add to the folder later
  stays out until you say so. With a password and an expiry date, revoked at any moment, and everything in one ZIP that
  the browser puts together.
- **Space for each person.** Quotas, who can enter and who administrates, from a screen.
- **Your accounts.** Login and permissions are the ones of [Ory](https://www.ory.com), through
  [Bia](https://github.com/litline/bia). The app logs in with your browser, and never sees a password.
- **Light, dark, Spanish and English.** Chosen on the server, so the HTML already comes right.

## Quick start

Needs Node 24, Docker, and the repositories of [Bia](https://github.com/litline/bia) and
[Block IO](https://github.com/litline/block-io).

1. In Bia: `ALLOWED_ORIGINS=http://localhost:4300` in its `.env`, `npm run ory:up`, and start it (port 4200).
   Create an account there, in `/registration`.
2. Here:

```bash
cp .env.example .env
npm install
npm run dev:up                            # PostgreSQL and Block IO. BLOCK_IO_FOLDER says where its repository is
npm run dev:setup                         # OAuth2 client of Vitral
npm run grant-access -- you@example.com   # creates the profiles, and that account administrates
npm start                                 # http://localhost:4300
npm run start:transfer                    # in another terminal: without it nothing is uploaded or downloaded
```

The installers of the app, in `dist/app`, with Docker and for the server you say:

```bash
VITRAL_URL=https://files.example.com npm run build:app
```

## How it fits

```mermaid
flowchart LR
    browser([Browser]) -- pages and API --> vitral[Vitral]
    app([App]) -- pages and API --> vitral
    browser == files, WebRTC ==> transfer[Transfer service]
    app == files, QUIC ==> transfer
    transfer -- signed permits --> vitral
    transfer --> blockio[Block IO]
    vitral -- tags, folders, quotas --> postgres[(PostgreSQL)]
    vitral -- login --> bia[Bia and Ory]

    classDef light fill:#0c100f,stroke:#46bdf5,stroke-width:2px,color:#dbe3de
    classDef service fill:#0c100f,stroke:#6a6e6c,color:#dbe3de
    classDef outside fill:none,stroke:#85847c
    class vitral,transfer light
    class blockio,postgres,bia service
    class browser,app outside
```

The API says who can move what, and the transfer service moves it. The bytes live in Block IO, in blocks that are not
repeated; PostgreSQL only knows what the files are.

**Another application can keep its files here too**, with a service account of Hydra and its own space, apart from the
ones of the people. The client and the transfers are the package
[`@litline/vitral`](src/package/README.md), and `npm run add-application` registers it.

## Documentation

| | What it has |
| --- | --- |
| [Development](docs/development.md) | Scripts, folders, the app and releases |
| [Design](docs/diseno.md) | How everything works, with what was measured to decide it. In Spanish |
| [Deploy](docs/despliegue.md) | Step by step, in a Kubernetes cluster with Flux. In Spanish |

## License

[MIT](LICENSE): use it, change it and ship it, also in closed products, keeping its notice.

What Vitral distributes keeps its own license:

- **Dependencies**: `3rdpartylicenses.txt`, which every build leaves in `dist/vitral` and goes inside the image.
- **Fonts**: Saira and JetBrains Mono (SIL Open Font License 1.1) and Material Symbols (Apache 2.0), in
  [`third-party-fonts.txt`](public/third-party-fonts.txt), also served by Vitral at `/third-party-fonts.txt`.

Ory is a name of its owner, used here only to say what Vitral works with.

---

<p align="center">
  <img alt="" src="assets/logo-mark.svg" width="48"><br>
  <sub>Vitral is part of <a href="https://litline.dev/en/">Litline</a>. Built with <a href="https://github.com/litline/design">its components</a>. Next to <a href="https://github.com/litline/bia">Bia</a> and <a href="https://github.com/litline/block-io">Block IO</a>.</sub>
</p>
