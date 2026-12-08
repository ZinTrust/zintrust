# ZinTrust Developer Pack

The complete ZinTrust VS Code extension suite in one install.

[![Marketplace Version](https://vsmarketplacebadges.dev/version-short/zintrust.zintrust-developer-pack.svg)](https://marketplace.visualstudio.com/items?itemName=zintrust.zintrust-developer-pack) [![License: MIT](https://img.shields.io/badge/license-MIT-green.svg)](https://github.com/ZinTrust/zintrust/blob/master/exts/zintrust-developer-pack/LICENSE.md)

## Included Extensions

- ZinTrust Core — dashboard, explorer, QA, scaffolding, helper autocomplete
- ZinTrust Routes Explorer — route inventory and navigation
- ZinTrust ORM + Migrations Studio — models, schema, and migrations
- ZinTrust Workers + Queue Console — workers, queues, and schedules
- ZinTrust Trace + Runtime Debugger — runtime diagnostics
- ZinTrust Cloudflare Toolkit — Workers-mode readiness and startup
- ZinTrust Secrets + Environment Manager — env hygiene and key generation
- ZinTrust Notifications + Templates Studio — mail and notification templates
- ZinTrust Adapter Installer — adapter catalogue and inventory
- ZinTrust Project Doctor — project health checks and failure explanations
- ZinTrust Upgrade Assistant — version checks and upgrade previews
- ZinTrust Docs + Recipes — documentation search and recipe browser

## Overview

Developer Pack is a meta-extension (extension pack) that installs the entire ZinTrust tooling suite. Install this single extension to get all ZinTrust productivity extensions at once.

## Features

- Installs all 12 ZinTrust extensions as a single, versioned unit.
- No runtime commands of its own — each included extension contributes its own commands and views.

## Requirements

- Visual Studio Code 1.95 or newer.
- A ZinTrust project open in the workspace (the extension drives the project's `zin` CLI and npm scripts).
- Node.js 22.12 or newer for the ZinTrust CLI and its dependencies.

## Installation

1. Open **Extensions** (`Ctrl+Shift+X` / `Cmd+Shift+X`) in VS Code.
2. Search for **ZinTrust Developer Pack**.
3. Click **Install**.

Or install from the command line:

```bash
code --install-extension zintrust.zintrust-developer-pack
```

To install a packaged build without the Marketplace (side-load): download the `.vsix` from the release artifacts, then use **Extensions view → … → Install from VSIX…**.

## Commands

Open the Command Palette (`Ctrl+Shift+P` / `Cmd+Shift+P`) and type “ZinTrust”:

| Command | ID | Description |
| --- | --- | --- |


## Usage

Install the pack, then open a ZinTrust project. Individual extensions can still be disabled separately in the Extensions view if you want a lighter setup.

## Limitations

- Removing the pack does not remove already-installed extensions; uninstall them individually if needed.
- Adding a new suite extension requires a pack version update.

## Support

- Issues: [github.com/ZinTrust/zintrust/issues](https://github.com/ZinTrust/zintrust/issues)
- Documentation: [zintrust.com](https://zintrust.com)
- X (Twitter): [@zintrustjs](https://x.com/zintrustjs)
- LinkedIn: [ZinTrust](https://linkedin.com/company/zintrustjs)

## Contributing

This extension lives in the ZinTrust monorepo under `exts/zintrust-developer-pack`. See the [repository README](https://github.com/ZinTrust/zintrust) for development and contribution guidelines.

## License

MIT — see [LICENSE.md](LICENSE.md).
