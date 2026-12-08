# ZinTrust Adapter Installer

Guided installer and inventory for ZinTrust adapter packages.

[![Marketplace Version](https://vsmarketplacebadges.dev/version-short/zintrust.zintrust-adapter-installer.svg)](https://marketplace.visualstudio.com/items?itemName=zintrust.zintrust-adapter-installer) [![License: MIT](https://img.shields.io/badge/license-MIT-green.svg)](https://github.com/ZinTrust/zintrust/blob/master/exts/zintrust-adapter-installer/LICENSE.md)

## Overview

Browse the curated catalogue of ZinTrust adapter packages (databases, caches, queues, mail, storage, proxies, and tooling), install them with one command, and keep an inventory of the adapters your project already uses.

## Features

- Curated, searchable adapter catalogue — `@zintrust/db-*`, `@zintrust/cache-*`, `@zintrust/queue-*`, `@zintrust/mail-*`, `@zintrust/storage-*`, proxies, and more.
- One-command install through the project's package manager (`npm install <package>` in the integrated terminal).
- Installed-adapter inventory that scans `package.json` dependencies, devDependencies, and peerDependencies for `@zintrust/*` packages.
- Markdown inventory report for reviews and onboarding.

## Requirements

- Visual Studio Code 1.95 or newer.
- A ZinTrust project open in the workspace (the extension drives the project's `zin` CLI and npm scripts).
- Node.js 22.12 or newer for the ZinTrust CLI and its dependencies.

## Installation

1. Open **Extensions** (`Ctrl+Shift+X` / `Cmd+Shift+X`) in VS Code.
2. Search for **ZinTrust Adapter Installer**.
3. Click **Install**.

Or install from the command line:

```bash
code --install-extension zintrust.zintrust-adapter-installer
```

To install a packaged build without the Marketplace (side-load): download the `.vsix` from the release artifacts, then use **Extensions view → … → Install from VSIX…**.

## Commands

Open the Command Palette (`Ctrl+Shift+P` / `Cmd+Shift+P`) and type “ZinTrust”:

| Command | ID | Description |
| --- | --- | --- |
| ZinTrust Adapters: Install Adapter | `zintrustAdapters.installAdapter` | Pick an adapter package and install it. |
| ZinTrust Adapters: Show Installed | `zintrustAdapters.showInstalled` | Generate the installed-adapter inventory report. |

## Usage

**Install Adapter** runs `npm install '<package>'` in the integrated terminal, so post-install scripts of the adapter package run exactly as they would from your shell.

## Generated Reports

Reports are written into `.vscode/zintrust/` inside the active workspace.

- `installed-adapters.md` — Lists every `@zintrust/*` package (excluding `@zintrust/core`) found in the project manifest.

## Limitations

- The inventory reads the workspace `package.json` only; transitive `@zintrust/*` packages are not listed.
- Installation requires npm (the default package manager for ZinTrust projects).

## Support

- Issues: [github.com/ZinTrust/zintrust/issues](https://github.com/ZinTrust/zintrust/issues)
- Documentation: [zintrust.com](https://zintrust.com)
- X (Twitter): [@zintrustjs](https://x.com/zintrustjs)
- LinkedIn: [ZinTrust](https://linkedin.com/company/zintrustjs)

## Contributing

This extension lives in the ZinTrust monorepo under `exts/zintrust-adapter-installer`. See the [repository README](https://github.com/ZinTrust/zintrust) for development and contribution guidelines.

## License

MIT — see [LICENSE.md](LICENSE.md).
