# ZinTrust Upgrade Assistant

Version awareness and upgrade previews for ZinTrust projects.

[![Marketplace Version](https://vsmarketplacebadges.dev/version-short/zintrust.zintrust-upgrade-assistant.svg)](https://marketplace.visualstudio.com/items?itemName=zintrust.zintrust-upgrade-assistant) [![License: MIT](https://img.shields.io/badge/license-MIT-green.svg)](https://github.com/ZinTrust/zintrust/blob/master/exts/zintrust-upgrade-assistant/LICENSE.md)

## Overview

Check which `@zintrust/core` version a project uses and review what changed between releases before upgrading.

## Features

- Reads the installed `@zintrust/core` version from the workspace `package.json`.
- Opens the project changelog (`docs/change-log.md`, falling back to `CHANGELOG.md`) for release notes.
- Writes an upgrade summary with the detected version and changelog location.

## Requirements

- Visual Studio Code 1.95 or newer.
- A ZinTrust project open in the workspace (the extension drives the project's `zin` CLI and npm scripts).
- Node.js 22.12 or newer for the ZinTrust CLI and its dependencies.

## Installation

1. Open **Extensions** (`Ctrl+Shift+X` / `Cmd+Shift+X`) in VS Code.
2. Search for **ZinTrust Upgrade Assistant**.
3. Click **Install**.

Or install from the command line:

```bash
code --install-extension zintrust.zintrust-upgrade-assistant
```

To install a packaged build without the Marketplace (side-load): download the `.vsix` from the release artifacts, then use **Extensions view → … → Install from VSIX…**.

## Commands

Open the Command Palette (`Ctrl+Shift+P` / `Cmd+Shift+P`) and type “ZinTrust”:

| Command | ID | Description |
| --- | --- | --- |
| ZinTrust Upgrade: Check Project | `zintrustUpgrade.checkProject` | Detect the current core version and write the upgrade summary. |
| ZinTrust Upgrade: Preview Upgrade | `zintrustUpgrade.previewUpgrade` | Open the changelog to review recent changes. |

## Usage

The assistant is read-only by design — it never upgrades dependencies itself. To upgrade a project, use `zin upgrade` from a terminal after reviewing the changelog.

## Generated Reports

Reports are written into `.vscode/zintrust/` inside the active workspace.

- `upgrade-summary.md` — Detected `@zintrust/core` version and the changelog file used.

## Limitations

- The version is read from the manifest; it does not resolve the actually-installed version in `node_modules` or the registry.
- Projects without `docs/change-log.md` or `CHANGELOG.md` will report the changelog as missing.

## Support

- Issues: [github.com/ZinTrust/zintrust/issues](https://github.com/ZinTrust/zintrust/issues)
- Documentation: [zintrust.com](https://zintrust.com)
- X (Twitter): [@zintrustjs](https://x.com/zintrustjs)
- LinkedIn: [ZinTrust](https://linkedin.com/company/zintrustjs)

## Contributing

This extension lives in the ZinTrust monorepo under `exts/zintrust-upgrade-assistant`. See the [repository README](https://github.com/ZinTrust/zintrust) for development and contribution guidelines.

## License

MIT — see [LICENSE.md](LICENSE.md).
