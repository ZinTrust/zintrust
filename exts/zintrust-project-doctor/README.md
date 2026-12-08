# ZinTrust Project Doctor

Project health checks and human-readable failure explanations for ZinTrust projects.

[![Marketplace Version](https://vsmarketplacebadges.dev/version-short/zintrust.zintrust-project-doctor.svg)](https://marketplace.visualstudio.com/items?itemName=zintrust.zintrust-project-doctor) [![License: MIT](https://img.shields.io/badge/license-MIT-green.svg)](https://github.com/ZinTrust/zintrust/blob/master/exts/zintrust-project-doctor/LICENSE.md)

## Overview

Run the ZinTrust architecture doctor and the standard QA commands from one place, and get pointed to the right documentation when something fails.

## Features

- Quick pick that runs `zin doctor:architecture`, `npm run lint`, `npm run type-check`, `npm test`, or `zin qa`.
- Failure explainer that categorizes errors and links the matching documentation page (architecture, migrations, routing, Cloudflare setup, workers/queues, templates).

## Requirements

- Visual Studio Code 1.95 or newer.
- A ZinTrust project open in the workspace (the extension drives the project's `zin` CLI and npm scripts).
- Node.js 22.12 or newer for the ZinTrust CLI and its dependencies.

## Installation

1. Open **Extensions** (`Ctrl+Shift+X` / `Cmd+Shift+X`) in VS Code.
2. Search for **ZinTrust Project Doctor**.
3. Click **Install**.

Or install from the command line:

```bash
code --install-extension zintrust.zintrust-project-doctor
```

To install a packaged build without the Marketplace (side-load): download the `.vsix` from the release artifacts, then use **Extensions view → … → Install from VSIX…**.

## Commands

Open the Command Palette (`Ctrl+Shift+P` / `Cmd+Shift+P`) and type “ZinTrust”:

| Command | ID | Description |
| --- | --- | --- |
| ZinTrust Doctor: Run Checks | `zintrustDoctor.runChecks` | Pick and run a health-check command in the ZinTrust terminal. |
| ZinTrust Doctor: Explain Failure | `zintrustDoctor.explainFailure` | Categorize an error message and open the related documentation. |

## Usage

**Explain Failure** accepts a pasted error message, classifies it (architecture, migrations, routing, Cloudflare, workers/queues, or templates), and opens the relevant docs page in `docs/`.

## Limitations

- The explainer is keyword-based and only covers the documented failure categories.
- Checks run in the integrated terminal; results are not parsed back into VS Code problems.

## Support

- Issues: [github.com/ZinTrust/zintrust/issues](https://github.com/ZinTrust/zintrust/issues)
- Documentation: [zintrust.com](https://zintrust.com)
- X (Twitter): [@zintrustjs](https://x.com/zintrustjs)
- LinkedIn: [ZinTrust](https://linkedin.com/company/zintrustjs)

## Contributing

This extension lives in the ZinTrust monorepo under `exts/zintrust-project-doctor`. See the [repository README](https://github.com/ZinTrust/zintrust) for development and contribution guidelines.

## License

MIT — see [LICENSE.md](LICENSE.md).
