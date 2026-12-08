# ZinTrust Docs + Recipes

Full-text search and curated recipes for ZinTrust documentation, inside VS Code.

[![Marketplace Version](https://vsmarketplacebadges.dev/version-short/zintrust.zintrust-docs-recipes.svg)](https://marketplace.visualstudio.com/items?itemName=zintrust.zintrust-docs-recipes) [![License: MIT](https://img.shields.io/badge/license-MIT-green.svg)](https://github.com/ZinTrust/zintrust/blob/master/exts/zintrust-docs-recipes/LICENSE.md)

## Overview

Search every markdown page in the project's `docs/` folder and jump straight into curated recipe pages — routing, migrations, scheduling, tracing, cloud deployment, and markdown templates — without leaving the editor.

## Features

- Full-text search across `docs/**/*.md` with result navigation.
- Curated recipe browser for the most-visited ZinTrust topics.
- Opens results as regular editor tabs so VS Code search, folding, and markdown preview all work.

## Requirements

- Visual Studio Code 1.95 or newer.
- A ZinTrust project open in the workspace (the extension drives the project's `zin` CLI and npm scripts).
- Node.js 22.12 or newer for the ZinTrust CLI and its dependencies.

## Installation

1. Open **Extensions** (`Ctrl+Shift+X` / `Cmd+Shift+X`) in VS Code.
2. Search for **ZinTrust Docs + Recipes**.
3. Click **Install**.

Or install from the command line:

```bash
code --install-extension zintrust.zintrust-docs-recipes
```

To install a packaged build without the Marketplace (side-load): download the `.vsix` from the release artifacts, then use **Extensions view → … → Install from VSIX…**.

## Commands

Open the Command Palette (`Ctrl+Shift+P` / `Cmd+Shift+P`) and type “ZinTrust”:

| Command | ID | Description |
| --- | --- | --- |
| ZinTrust Docs: Search | `zintrustDocs.search` | Search the documentation for a phrase and open a result. |
| ZinTrust Docs: Open Recipes | `zintrustDocs.openRecipes` | Pick a curated recipe page and open it. |

## Usage

Search matches are case-insensitive across all `docs/**/*.md` files. Pick a result to open the page at that topic; the result list is grouped per file.

## Limitations

- Only literal phrase search is supported (no regex or fuzzy matching).
- Search scope is the `docs/` folder of the workspace; the docs website is not indexed.

## Support

- Issues: [github.com/ZinTrust/zintrust/issues](https://github.com/ZinTrust/zintrust/issues)
- Documentation: [zintrust.com](https://zintrust.com)
- X (Twitter): [@zintrustjs](https://x.com/zintrustjs)
- LinkedIn: [ZinTrust](https://linkedin.com/company/zintrustjs)

## Contributing

This extension lives in the ZinTrust monorepo under `exts/zintrust-docs-recipes`. See the [repository README](https://github.com/ZinTrust/zintrust) for development and contribution guidelines.

## License

MIT — see [LICENSE.md](LICENSE.md).
