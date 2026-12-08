# ZinTrust Workers + Queue Console

Workers, queue, and schedule operations for ZinTrust projects.

[![Marketplace Version](https://vsmarketplacebadges.dev/version-short/zintrust.zintrust-workers-queue-console.svg)](https://marketplace.visualstudio.com/items?itemName=zintrust.zintrust-workers-queue-console) [![License: MIT](https://img.shields.io/badge/license-MIT-green.svg)](https://github.com/ZinTrust/zintrust/blob/master/exts/zintrust-workers-queue-console/LICENSE.md)

## Overview

Check system-wide worker health and run registered schedules from VS Code.

## Features

- System-wide worker summary via `zin worker:summary`.
- Run a schedule once via `zin schedule:run --name <name>`.
- Schedule discovery from `app/Schedules/**/*.ts` with name suggestions.

## Requirements

- Visual Studio Code 1.95 or newer.
- A ZinTrust project open in the workspace (the extension drives the project's `zin` CLI and npm scripts).
- Node.js 22.12 or newer for the ZinTrust CLI and its dependencies.

## Installation

1. Open **Extensions** (`Ctrl+Shift+X` / `Cmd+Shift+X`) in VS Code.
2. Search for **ZinTrust Workers + Queue Console**.
3. Click **Install**.

Or install from the command line:

```bash
code --install-extension zintrust.zintrust-workers-queue-console
```

To install a packaged build without the Marketplace (side-load): download the `.vsix` from the release artifacts, then use **Extensions view → … → Install from VSIX…**.

## Commands

Open the Command Palette (`Ctrl+Shift+P` / `Cmd+Shift+P`) and type “ZinTrust”:

| Command | ID | Description |
| --- | --- | --- |
| ZinTrust Workers: Show Status | `zintrustWorkers.showStatus` | Run `npm exec -- zin worker:summary` in the ZinTrust terminal. |
| ZinTrust Workers: Run Schedule | `zintrustWorkers.runSchedule` | Prompt for a schedule name and run it once. |

## Usage

Schedule names follow the framework's dotted convention (`group.name`, for example `jobTracking.cleanup`). The run-schedule prompt suggests names derived from the files in `app/Schedules/`.

## Limitations

- Worker start/stop/restart and dead-letter recovery are not exposed; use the `zin worker:*` and `zin queue:recovery` commands from a terminal.
- Schedule execution requires the schedule to be registered in the project.

## Support

- Issues: [github.com/ZinTrust/zintrust/issues](https://github.com/ZinTrust/zintrust/issues)
- Documentation: [zintrust.com](https://zintrust.com)
- X (Twitter): [@zintrustjs](https://x.com/zintrustjs)
- LinkedIn: [ZinTrust](https://linkedin.com/company/zintrustjs)

## Contributing

This extension lives in the ZinTrust monorepo under `exts/zintrust-workers-queue-console`. See the [repository README](https://github.com/ZinTrust/zintrust) for development and contribution guidelines.

## License

MIT — see [LICENSE.md](LICENSE.md).
