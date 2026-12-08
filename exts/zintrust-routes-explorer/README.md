# ZinTrust Routes Explorer

Inventory and navigation for the routes registered in a ZinTrust project.

[![Marketplace Version](https://vsmarketplacebadges.dev/version-short/zintrust.zintrust-routes-explorer.svg)](https://marketplace.visualstudio.com/items?itemName=zintrust.zintrust-routes-explorer) [![License: MIT](https://img.shields.io/badge/license-MIT-green.svg)](https://github.com/ZinTrust/zintrust/blob/master/exts/zintrust-routes-explorer/LICENSE.md)

## Overview

Scan route definitions across the app and packages, extract registration calls from the ZinTrust `Router` API, and export a summary you can paste into reviews or onboarding docs.

## Features

- Scans `routes/**`, `src/routes/**`, and `packages/**/routes/**` for route files.
- Recognizes `Router.get/post/put/patch/delete/del/any`, `createRouter`, `group(…`, and `resource(…` registrations.
- Markdown summary export grouped per file with call counts.

## Requirements

- Visual Studio Code 1.95 or newer.
- A ZinTrust project open in the workspace (the extension drives the project's `zin` CLI and npm scripts).
- Node.js 22.12 or newer for the ZinTrust CLI and its dependencies.

## Installation

1. Open **Extensions** (`Ctrl+Shift+X` / `Cmd+Shift+X`) in VS Code.
2. Search for **ZinTrust Routes Explorer**.
3. Click **Install**.

Or install from the command line:

```bash
code --install-extension zintrust.zintrust-routes-explorer
```

To install a packaged build without the Marketplace (side-load): download the `.vsix` from the release artifacts, then use **Extensions view → … → Install from VSIX…**.

## Commands

Open the Command Palette (`Ctrl+Shift+P` / `Cmd+Shift+P`) and type “ZinTrust”:

| Command | ID | Description |
| --- | --- | --- |
| ZinTrust Routes: Refresh | `zintrustRoutes.refresh` | Rescan the workspace for route registrations. |
| ZinTrust Routes: Export Summary | `zintrustRoutes.exportSummary` | Write the routes summary report and open it. |

## Generated Reports

Reports are written into `.vscode/zintrust/` inside the active workspace.

- `routes-summary.md` — Per-file route inventory with registration counts across the scanned folders.

## Limitations

- Extraction is heuristic (pattern-based); it lists registrations, not a fully resolved route table. For the authoritative table use `zin routes`.
- Middleware metadata and route parameters are not resolved.

## Support

- Issues: [github.com/ZinTrust/zintrust/issues](https://github.com/ZinTrust/zintrust/issues)
- Documentation: [zintrust.com](https://zintrust.com)
- X (Twitter): [@zintrustjs](https://x.com/zintrustjs)
- LinkedIn: [ZinTrust](https://linkedin.com/company/zintrustjs)

## Contributing

This extension lives in the ZinTrust monorepo under `exts/zintrust-routes-explorer`. See the [repository README](https://github.com/ZinTrust/zintrust) for development and contribution guidelines.

## License

MIT — see [LICENSE.md](LICENSE.md).
