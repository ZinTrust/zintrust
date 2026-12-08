# ZinTrust Notifications + Templates Studio

Create and preview ZinTrust markdown mail and notification templates.

[![Marketplace Version](https://vsmarketplacebadges.dev/version-short/zintrust.zintrust-notifications-templates-studio.svg)](https://marketplace.visualstudio.com/items?itemName=zintrust.zintrust-notifications-templates-studio) [![License: MIT](https://img.shields.io/badge/license-MIT-green.svg)](https://github.com/ZinTrust/zintrust/blob/master/exts/zintrust-notifications-templates-studio/LICENSE.md)

## Overview

Scaffold markdown templates for the ZinTrust mail and notification systems and preview them rendered, directly from VS Code.

## Features

- Guided template creation for mail (`zin make:mail-template`) and notifications (`zin make:notification-template`).
- Rendered preview through the built-in markdown preview.
- Template discovery across `src/**`, `app/**`, and `docs/**` for mail/notification markdown files.

## Requirements

- Visual Studio Code 1.95 or newer.
- A ZinTrust project open in the workspace (the extension drives the project's `zin` CLI and npm scripts).
- Node.js 22.12 or newer for the ZinTrust CLI and its dependencies.

## Installation

1. Open **Extensions** (`Ctrl+Shift+X` / `Cmd+Shift+X`) in VS Code.
2. Search for **ZinTrust Notifications + Templates Studio**.
3. Click **Install**.

Or install from the command line:

```bash
code --install-extension zintrust.zintrust-notifications-templates-studio
```

To install a packaged build without the Marketplace (side-load): download the `.vsix` from the release artifacts, then use **Extensions view → … → Install from VSIX…**.

## Commands

Open the Command Palette (`Ctrl+Shift+P` / `Cmd+Shift+P`) and type “ZinTrust”:

| Command | ID | Description |
| --- | --- | --- |
| ZinTrust Templates: Create Template | `zintrustTemplates.createTemplate` | Pick mail or notification and scaffold a markdown template. |
| ZinTrust Templates: Preview Template | `zintrustTemplates.previewTemplate` | Pick a discovered template and open the markdown preview. |

## Usage

**Create Template** asks for a template name and runs the matching `zin make:*-template` command, so files land in the framework's conventional folders (`src/mail/markdown` or `src/notification/markdown`). **Preview Template** lists candidate markdown files (filtered by `mail`, `notification`, or `markdown` in the path) and opens `markdown.showPreview`.

## Limitations

- The preview uses the standard markdown renderer; template variables are shown as-is, not interpolated.
- Template creation requires the `zin` CLI from the project dependencies.

## Support

- Issues: [github.com/ZinTrust/zintrust/issues](https://github.com/ZinTrust/zintrust/issues)
- Documentation: [zintrust.com](https://zintrust.com)
- X (Twitter): [@zintrustjs](https://x.com/zintrustjs)
- LinkedIn: [ZinTrust](https://linkedin.com/company/zintrustjs)

## Contributing

This extension lives in the ZinTrust monorepo under `exts/zintrust-notifications-templates-studio`. See the [repository README](https://github.com/ZinTrust/zintrust) for development and contribution guidelines.

## License

MIT — see [LICENSE.md](LICENSE.md).
