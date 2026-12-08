# ZinTrust ORM + Migrations Studio

Models, schema awareness, and safe migration shortcuts for ZinTrust projects.

[![Marketplace Version](https://vsmarketplacebadges.dev/version-short/zintrust.zintrust-orm-migrations-studio.svg)](https://marketplace.visualstudio.com/items?itemName=zintrust.zintrust-orm-migrations-studio) [![License: MIT](https://img.shields.io/badge/license-MIT-green.svg)](https://github.com/ZinTrust/zintrust/blob/master/exts/zintrust-orm-migrations-studio/LICENSE.md)

## Overview

Keep an eye on your migration landscape and generate migrations with the framework's opinionated naming, without touching the terminal.

## Features

- Create-table migrations via `zin cm <model> --no-interactive` (generates `create_<models>_table`).
- Add-column migrations via `zin am <column> <model> --no-interactive` (generates `add_<column>_<models>_table`).
- Schema inspection that inventories `database/migrations/**/*.ts` and writes a summary report.

## Requirements

- Visual Studio Code 1.95 or newer.
- A ZinTrust project open in the workspace (the extension drives the project's `zin` CLI and npm scripts).
- Node.js 22.12 or newer for the ZinTrust CLI and its dependencies.

## Installation

1. Open **Extensions** (`Ctrl+Shift+X` / `Cmd+Shift+X`) in VS Code.
2. Search for **ZinTrust ORM + Migrations Studio**.
3. Click **Install**.

Or install from the command line:

```bash
code --install-extension zintrust.zintrust-orm-migrations-studio
```

To install a packaged build without the Marketplace (side-load): download the `.vsix` from the release artifacts, then use **Extensions view → … → Install from VSIX…**.

## Commands

Open the Command Palette (`Ctrl+Shift+P` / `Cmd+Shift+P`) and type “ZinTrust”:

| Command | ID | Description |
| --- | --- | --- |
| ZinTrust Data: Create Migration | `zintrustData.createMigration` | Prompt for a model name and create a table migration. |
| ZinTrust Data: Add Column Migration | `zintrustData.addColumnMigration` | Prompt for a column and model, then create an add-column migration. |
| ZinTrust Data: Inspect Schema | `zintrustData.inspectSchema` | Write the migration summary report and open it. |

## Usage

Both migration commands run with `--no-interactive`, making them safe and predictable in CI or when your terminal cannot show prompts. The inspect command lists every migration file sorted by path with a total count.

## Generated Reports

Reports are written into `.vscode/zintrust/` inside the active workspace.

- `schema-summary.md` — Migration count, sorted migration list, and pointers to `config/database.ts` and `docs/migrations.md`.

## Limitations

- Migration status (applied vs pending) is not read from the database; the report is file-based.
- A visual relationship map is not included.

## Support

- Issues: [github.com/ZinTrust/zintrust/issues](https://github.com/ZinTrust/zintrust/issues)
- Documentation: [zintrust.com](https://zintrust.com)
- X (Twitter): [@zintrustjs](https://x.com/zintrustjs)
- LinkedIn: [ZinTrust](https://linkedin.com/company/zintrustjs)

## Contributing

This extension lives in the ZinTrust monorepo under `exts/zintrust-orm-migrations-studio`. See the [repository README](https://github.com/ZinTrust/zintrust) for development and contribution guidelines.

## License

MIT — see [LICENSE.md](LICENSE.md).
