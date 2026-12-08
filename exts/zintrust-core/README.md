# ZinTrust Core

The primary ZinTrust companion for VS Code — project dashboard, explorer shortcuts, QA workflows, scaffolding, and helper-aware autocomplete.

[![Marketplace Version](https://vsmarketplacebadges.dev/version-short/zintrust.zintrust-core.svg)](https://marketplace.visualstudio.com/items?itemName=zintrust.zintrust-core) [![License: MIT](https://img.shields.io/badge/license-MIT-green.svg)](https://github.com/ZinTrust/zintrust/blob/master/exts/zintrust-core/LICENSE.md)

## Overview

ZinTrust Core is the main entry point of the ZinTrust VS Code suite. It gives you one place to open the files you reach for first, run framework workflows, scaffold resources with the current `zin` CLI surface, and autocomplete shared helpers from `@helper/index`.

## Features

- **ZinTrust Explorer** — a sidebar tree view with grouped shortcuts for project files and workflows.
- **Status bar entry** — a persistent `$(tools) ZinTrust` button that opens the project dashboard.
- **Project dashboard** — a webview with action cards for README, routes, database config, CLI reference, QA, and scaffolding.
- **Helper autocomplete** — completion for all 49 helpers exported from `@helper/index` (including `isNull`, `isObject`, `isUUID`, `toSafeString`), with automatic import merging.
- **QA workflows** — run `zin qa`, `npm run lint`, `npm run type-check`, `npm test`, or `npm run -s coverage:patch` from a quick pick.
- **Resource scaffolding** — create controllers, models, middleware, routes, factories, seeders, workflows, migrations (`zin cm`), and markdown mail/notification templates through guided prompts.

## Requirements

- Visual Studio Code 1.95 or newer.
- A ZinTrust project open in the workspace (the extension drives the project's `zin` CLI and npm scripts).
- Node.js 22.12 or newer for the ZinTrust CLI and its dependencies.

## Installation

1. Open **Extensions** (`Ctrl+Shift+X` / `Cmd+Shift+X`) in VS Code.
2. Search for **ZinTrust Core**.
3. Click **Install**.

Or install from the command line:

```bash
code --install-extension zintrust.zintrust-core
```

To install a packaged build without the Marketplace (side-load): download the `.vsix` from the release artifacts, then use **Extensions view → … → Install from VSIX…**.

## Commands

Open the Command Palette (`Ctrl+Shift+P` / `Cmd+Shift+P`) and type “ZinTrust”:

| Command | ID | Description |
| --- | --- | --- |
| ZinTrust: Open Dashboard | `zintrustCore.openDashboard` | Open the project dashboard webview. |
| ZinTrust: Open README | `zintrustCore.openReadme` | Open `README.md` (falls back to `docs/getting-started.md`). |
| ZinTrust: Open Routes | `zintrustCore.openRoutes` | Open `routes/api.ts` (falls back to `src/routes/CoreRoutes.ts`). |
| ZinTrust: Open Database Config | `zintrustCore.openDatabaseConfig` | Open `config/database.ts`. |
| ZinTrust: Open CLI Reference | `zintrustCore.openCliReference` | Open `docs/cli-reference.md` (falls back to `docs/cli-guide.md`). |
| ZinTrust: Run QA | `zintrustCore.runQa` | Pick and run a QA command in the ZinTrust terminal. |
| ZinTrust: Create Resource | `zintrustCore.createResource` | Scaffold a framework resource via the `zin` CLI. |

## Usage

**Scaffolding** uses the current CLI surface: `zin add controller|model|middleware|routes|factory|seeder|workflow <name>` for resources, `zin cm <model> --no-interactive` for migrations, and `zin make:mail-template` / `zin make:notification-template` for markdown templates.



**Helper completions** trigger after typing `is` (or `toSafeString`) in TypeScript/JavaScript files. Accepting a suggestion inserts the call and adds (or merges into) the `import { … } from '@helper/index'` statement automatically.

## Limitations

- File shortcuts open the first existing candidate path; if none exist, a warning lists the expected locations.
- Scaffolding commands run interactively in the integrated terminal when prompts require them.

## Support

- Issues: [github.com/ZinTrust/zintrust/issues](https://github.com/ZinTrust/zintrust/issues)
- Documentation: [zintrust.com](https://zintrust.com)
- X (Twitter): [@zintrustjs](https://x.com/zintrustjs)
- LinkedIn: [ZinTrust](https://linkedin.com/company/zintrustjs)

## Contributing

This extension lives in the ZinTrust monorepo under `exts/zintrust-core`. See the [repository README](https://github.com/ZinTrust/zintrust) for development and contribution guidelines.

## License

MIT — see [LICENSE.md](LICENSE.md).
