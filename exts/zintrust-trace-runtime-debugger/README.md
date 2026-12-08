# ZinTrust Trace + Runtime Debugger

Runtime diagnostics for ZinTrust trace storage and architecture health.

[![Marketplace Version](https://vsmarketplacebadges.dev/version-short/zintrust.zintrust-trace-runtime-debugger.svg)](https://marketplace.visualstudio.com/items?itemName=zintrust.zintrust-trace-runtime-debugger) [![License: MIT](https://img.shields.io/badge/license-MIT-green.svg)](https://github.com/ZinTrust/zintrust/blob/master/exts/zintrust-trace-runtime-debugger/LICENSE.md)

## Overview

Open the ZinTrust trace dashboard and verify runtime/architecture health without leaving the editor.

## Features

- Trace dashboard access via `zin trace:status` (prints storage stats and dashboard location).
- Architecture/runtime check via `zin doctor:architecture`.

## Requirements

- Visual Studio Code 1.95 or newer.
- A ZinTrust project open in the workspace (the extension drives the project's `zin` CLI and npm scripts).
- Node.js 22.12 or newer for the ZinTrust CLI and its dependencies.

## Installation

1. Open **Extensions** (`Ctrl+Shift+X` / `Cmd+Shift+X`) in VS Code.
2. Search for **ZinTrust Trace + Runtime Debugger**.
3. Click **Install**.

Or install from the command line:

```bash
code --install-extension zintrust.zintrust-trace-runtime-debugger
```

To install a packaged build without the Marketplace (side-load): download the `.vsix` from the release artifacts, then use **Extensions view → … → Install from VSIX…**.

## Commands

Open the Command Palette (`Ctrl+Shift+P` / `Cmd+Shift+P`) and type “ZinTrust”:

| Command | ID | Description |
| --- | --- | --- |
| ZinTrust Trace: Open Viewer | `zintrustTrace.openViewer` | Run `npm exec -- zin trace:status` in the ZinTrust terminal. |
| ZinTrust Trace: Check Runtime | `zintrustTrace.checkRuntime` | Run `npm exec -- zin doctor:architecture` in the ZinTrust terminal. |

## Usage

The trace status command reports trace storage statistics and where the dashboard is served. Use `zin trace:prune` / `zin trace:clear` from a terminal for maintenance — the extension intentionally keeps destructive actions out of quick picks.

## Limitations

- The extension surfaces the CLI output in the integrated terminal; it does not embed the trace dashboard as a webview.

## Support

- Issues: [github.com/ZinTrust/zintrust/issues](https://github.com/ZinTrust/zintrust/issues)
- Documentation: [zintrust.com](https://zintrust.com)
- X (Twitter): [@zintrustjs](https://x.com/zintrustjs)
- LinkedIn: [ZinTrust](https://linkedin.com/company/zintrustjs)

## Contributing

This extension lives in the ZinTrust monorepo under `exts/zintrust-trace-runtime-debugger`. See the [repository README](https://github.com/ZinTrust/zintrust) for development and contribution guidelines.

## License

MIT — see [LICENSE.md](LICENSE.md).
