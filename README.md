<!-- markdownlint-disable MD033 -->

<div align="center">
  <img src="docs/icon.png" width="112" alt="Pi Roam Extensions" />
</div>

<div align="center">

  <h1>Pi Roam Extensions</h1>

  <p>A public monorepo of extensions for Pi Roam: every extension is one Pi Roam plugin in its own npm workspace, and the repository itself is one Pi Roam plugin source. Contributor and agent rules live in <a href="AGENTS.md">AGENTS.md</a>.</p>

  <p>
    <a href="#readme"><img src="https://img.shields.io/badge/Type-Monorepo-555" alt="Type: Monorepo"></a>
    <a href="https://github.com/apoapostolov/pi-roam-extensions"><img src="https://img.shields.io/badge/Language-TypeScript-3178c6" alt="Language: TypeScript"></a>
    <a href="https://github.com/apoapostolov/pi-roam-extensions"><img src="https://img.shields.io/badge/Plugin%20source-Pi%20Roam-555" alt="Plugin source: Pi Roam"></a>
    <a href="./LICENSE"><img src="https://img.shields.io/badge/License-MIT-green" alt="License: MIT"></a>
  </p>

</div>

<div align="center">
  <img src="docs/hero.png" width="100%" alt="Pi Roam Extensions: the Pi Roam blocks symbol and ROAM wordmark over a block grid" />
</div>

## Latest extension update

No extension was tagged in the last 7 days. Install the repo as a source (below), then run Apply so the Plugins page picks up the new extensions.

## Extensions

| Extension | What you get | Install |
| --- | --- | --- |
| [OpenCode Go Account Manager](packages/opencode-go-account-manager/README.md) | Manages your OpenCode Go accounts: rotates API keys by remaining quota and shows the quota pill in the title bar, beside the account. | `pi-roam plugin install npm:@apoapostolov/pi-roam-opencode-go-account-manager` |

Each extension lives in `packages/<extension>/` and carries its own `README.md`: what it does, what it runs, downloads or connects to, and how to set it up.

## Install

Clone the repo and add the folder as a Pi Roam plugin source; the Plugins page then lists every extension in it, each switched on and off on its own:

```sh
git clone https://github.com/apoapostolov/pi-roam-extensions.git
pi-roam plugin install ./pi-roam-extensions
```

An extension also installs alone from npm, once published:

```sh
pi-roam plugin install npm:@apoapostolov/pi-roam-<extension>
```

After a change to the source folder (a `git pull`), run Apply on the Plugins page or call `pi__control__plugins__apply({})`.

## Develop

```sh
npm install --ignore-scripts
npm run format
npm run check
npm test
npm run test:page
```

The root scripts run in every workspace (`--workspaces --if-present`). A single extension's checks run inside `packages/<extension>` with the same commands. `npm run test:page` needs Chrome or Chromium (`CHROMIUM_BIN` names a browser it does not find by itself). New extensions start from Pi Roam's own scaffold: `pi-roam plugin new packages/<extension> --name apo.<extension> --description "…"`, then follow [AGENTS.md](AGENTS.md).

