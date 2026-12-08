# ZinTrust Secrets + Environment Manager

Environment hygiene and application-key generation for ZinTrust projects.

[![Marketplace Version](https://vsmarketplacebadges.dev/version-short/zintrust.zintrust-secrets-environment-manager.svg)](https://marketplace.visualstudio.com/items?itemName=zintrust.zintrust-secrets-environment-manager) [![License: MIT](https://img.shields.io/badge/license-MIT-green.svg)](https://github.com/ZinTrust/zintrust/blob/master/exts/zintrust-secrets-environment-manager/LICENSE.md)

## Overview

Keep `.env*` files consistent, spot keys missing from `.env`, and generate application keys with the ZinTrust key tooling.

## Features

- Environment summary across all `.env*` files with key counts.
- Diff between `.env.example` and `.env` — lists keys defined in the example but missing from the live env.
- Key generation quick pick: `APP_KEY` (`zin key:generate`), `BULLETPROOF_SIGNING_SECRET` (`zin key:bulletproof`), or any custom key (`zin key:env <KEY>`).

## Requirements

- Visual Studio Code 1.95 or newer.
- A ZinTrust project open in the workspace (the extension drives the project's `zin` CLI and npm scripts).
- Node.js 22.12 or newer for the ZinTrust CLI and its dependencies.

## Installation

1. Open **Extensions** (`Ctrl+Shift+X` / `Cmd+Shift+X`) in VS Code.
2. Search for **ZinTrust Secrets + Environment Manager**.
3. Click **Install**.

Or install from the command line:

```bash
code --install-extension zintrust.zintrust-secrets-environment-manager
```

To install a packaged build without the Marketplace (side-load): download the `.vsix` from the release artifacts, then use **Extensions view → … → Install from VSIX…**.

## Commands

Open the Command Palette (`Ctrl+Shift+P` / `Cmd+Shift+P`) and type “ZinTrust”:

| Command | ID | Description |
| --- | --- | --- |
| ZinTrust Secrets: Check Environment | `zintrustSecrets.checkEnv` | Write the environment summary report and open it. |
| ZinTrust Secrets: Generate Key | `zintrustSecrets.generateKey` | Pick a key flow and run the matching `zin key:*` command. |

## Usage

**Check Environment** never prints secret values — the report counts keys and lists names only. **Generate Key** writes to the project through the `zin` CLI, which updates `.env` using the framework's own conventions.

## Generated Reports

Reports are written into `.vscode/zintrust/` inside the active workspace.

- `env-summary.md` — Per-file key counts and a "Missing From .env" section comparing `.env.example` with `.env`.

## Limitations

- Only key names are reported; the extension intentionally does not display secret values.
- Files must match the `KEY=` naming pattern to be counted.

## Support

- Issues: [github.com/ZinTrust/zintrust/issues](https://github.com/ZinTrust/zintrust/issues)
- Documentation: [zintrust.com](https://zintrust.com)
- X (Twitter): [@zintrustjs](https://x.com/zintrustjs)
- LinkedIn: [ZinTrust](https://linkedin.com/company/zintrustjs)

## Contributing

This extension lives in the ZinTrust monorepo under `exts/zintrust-secrets-environment-manager`. See the [repository README](https://github.com/ZinTrust/zintrust) for development and contribution guidelines.

## License

MIT — see [LICENSE.md](LICENSE.md).
