# Laravel to ZinTrust

Analyze a local Laravel application, review its migration mappings, and generate TypeScript scaffolds in a separate ZinTrust application. Use the included Model Context Protocol (MCP) server from your coding assistant, or call the JavaScript API directly.

**This is an assisted migration tool, not a complete PHP-to-TypeScript translator.** Static analysis does not execute PHP or change your Laravel files. Generated code is a starting point: business logic, authorization, schema details, integrations, and runtime behavior require developer review.

## Requirements

- **Node.js 22.12 or newer** and npm, with `node` and `npx` available to your MCP client.
- A local Laravel repository. Version detection and extraction profiles cover **Laravel 6 through 13**; application-specific packages and syntax may require manual migration.
- An MCP client supporting local stdio servers, such as Claude Code, Claude Desktop, Cursor, or VS Code with Copilot.
- For generation, a **separate, existing ZinTrust application**, created with `zin new`, declaring `@zintrust/core` and containing `config/` and `routes/api.ts`.
- For optional Artisan inspection only: PHP compatible with your source app, an `artisan` file, and installed Composer dependencies.

The analyzer itself needs neither PHP nor a running database. The target app needs its own dependencies and configuration for verification. The local MCP process requires filesystem access; it is not a hosted HTTP endpoint.

## Connect your coding assistant

No global installation is required. The MCP client starts the server with:

```bash
npx -y @zintrust/laravel-to-zintrust
```

The public MCP Registry listing is `io.github.ZinTrust/laravel-to-zintrust` (<https://registry.modelcontextprotocol.io/?q=laravel-to-zintrust>).

The command starts a **stdio MCP server**, not an interactive migration wizard. It can appear idle when run in a terminal because it is waiting for MCP messages. Pass the Laravel path as a tool argument, not as a command-line argument.

For reproducible installations, replace the package argument with `@zintrust/laravel-to-zintrust@<version>` using a published version you have reviewed.

### Claude Code

```bash
claude mcp add laravel-to-zintrust -- npx -y @zintrust/laravel-to-zintrust
```

Restart or reconnect the client after configuration changes and approve tool access according to your workflow.

### Claude Desktop and Cursor

Add the following entry to your client's MCP configuration. Cursor supports a project-level `.cursor/mcp.json`; Claude Desktop uses its own `claude_desktop_config.json`.

```json
{
  "mcpServers": {
    "laravel-to-zintrust": {
      "command": "npx",
      "args": ["-y", "@zintrust/laravel-to-zintrust"]
    }
  }
}
```

### VS Code and Copilot

Create `.vscode/mcp.json` in your workspace. VS Code uses **`servers`**, not `mcpServers`:

```json
{
  "servers": {
    "laravel-to-zintrust": {
      "type": "stdio",
      "command": "npx",
      "args": ["-y", "@zintrust/laravel-to-zintrust"]
    }
  }
}
```

Use VS Code's MCP server controls to start the server, review its trust prompt, and enable its tools in your chat session. Organization policies can restrict MCP availability.

### Install the binary instead

```bash
npm install --global @zintrust/laravel-to-zintrust
zin-migrate-laravel
```

You can then configure the client with `"command": "zin-migrate-laravel"` and `"args": []`. If the client cannot find Node or the binary, use its absolute executable path.

## A migration workflow

Keep the source, target, and checkpoint directory separate. Commit or back up the target before generation.

### 1. Analyze the Laravel app

Ask your assistant:

> Analyze `/absolute/path/legacy-app` with the Laravel-to-ZinTrust tools. Save the manifest in `/absolute/path/migration-state`. Report parse warnings and unsupported features before generating anything.

The underlying `analyze_laravel_project` input is:

```json
{
  "repoPath": "/absolute/path/legacy-app",
  "stateDir": "/absolute/path/migration-state"
}
```

The response contains a `manifestId`, source-version evidence, artifact counts, parse warnings, and the checkpoint path. Preserve the returned ID for subsequent calls.

Static scanning normally covers PHP files under `app/`, `routes/`, `database/`, `config/`, and `bootstrap/`. Optional `include` and `exclude` arrays accept globs, for example `"include": ["app/**/*.php", "routes/**/*.php"]`. Custom exclusions supplement the defaults.

### 2. Inspect mappings and make decisions

Call `list_artifacts` with the `manifestId`, optionally filtering by `kind`, such as `model`, `route`, or `migration`. Call `get_mapping` with an `itemId` and preferably the `manifestId` to inspect its source, proposed target, confidence, warnings, and documentation links.

Use `find_unsupported` to review manual decisions. Record an agreed resolution with `mark_resolved` using `manifestId`, `decisionId`, `resolution`, and `stateDir`. Recording a decision does not implement the missing behavior.

### 3. Generate into the target

Create the destination separately with the ZinTrust CLI:

```bash
zin new migrated-app
```

Ask the assistant to call `create_migration_plan`, then generate only the reviewed artifacts. A model-generation request looks like:

```json
{
  "manifestId": "<returned-manifest-id>",
  "itemId": "<model-item-id-from-list_artifacts>",
  "targetPath": "/absolute/path/migrated-app",
  "overwrite": false
}
```

Generation returns `written`, `skipped`, `needsReview`, and `errors`. Inspect every field. Files include a `NEEDS REVIEW` header; they are not production-ready merely because they were generated.

Existing generated destinations are skipped by default. **Exception:** route generation can patch the existing `routes/api.ts` to import and register `routes/laravel.ts`, even with `overwrite: false`. If its registration function is not recognized, add the registration manually as instructed in the result. Inspect the target diff after every generation step.

### 4. Validate behavior

Use `verify_migration` to compare route and schedule inventories:

```json
{
  "manifestId": "<returned-manifest-id>",
  "targetPath": "/absolute/path/migrated-app",
  "runtimes": false,
  "qa": false
}
```

With `runtimes: true` (the default), the tool invokes `zin s` and `zin s --wg`; `qa: true` also invokes `zin qa`. These commands execute your target app's code. Inventory/QA commands have a 30-second limit and runtime commands a six-second limit. A timeout is a failed check, not proof that a server is healthy.

Route and schedule comparisons do not establish feature parity. Independently run your target's type-checks, migrations, tests, and HTTP health checks on Node and Workers. Test authentication, permissions, transactions, jobs, schedules, and external services with representative application data before deployment.

### 5. Resume later

Manifests are held in memory during the server session. To resume after a restart:

1. Call `list_manifests` with the same `stateDir`.
2. Call `load_manifest` with the saved `manifestId` and `stateDir`.
3. Call `migration_status` or `resume` with the `manifestId` and `targetPath`.

Use `review_item` with `itemId`, `note`, `manifestId`, and `stateDir` to persist review notes. Checkpoints include source snippets and paths, so keep them private and outside both applications where practical. Reanalyze after source changes; a checkpoint is not a live view of the repository.

## Available tools

| Tool | Purpose and main inputs |
| --- | --- |
| `detect_laravel_version` | Detect version/profile and evidence: `repoPath`. |
| `analyze_laravel_project` | Inventory source: `repoPath`, optional `include`, `exclude`, `stateDir`. |
| `list_artifacts` | List manifest items: `manifestId`, optional `kind`. |
| `get_mapping` | Inspect an artifact mapping: `itemId`, optional `manifestId`. |
| `find_unsupported` | List manual decisions: `manifestId`. |
| `inspect_laravel_runtime` | Optionally invoke Artisan route/schedule inspection: `repoPath`. |
| `create_migration_plan` | Order the primary migration artifacts: `manifestId`. Review the full artifact list too. |
| `generate_model`, `generate_migration` | Generate one item: `manifestId`, `itemId`, `targetPath`, optional `overwrite`. |
| `generate_routes_and_controllers` | Generate route/controller scaffolds and attempt route registration. |
| `generate_jobs_and_workers`, `generate_schedules` | Generate queue and schedule scaffolds. |
| `generate_integrations` | Generate policy, event, listener, notification, mail, and broadcast review stubs. |
| `generate_auth_and_policies` | Generate JWT setup and policy stubs, retaining auth-package decisions. |
| `generate_config_and_adapters` | Generate selected driver/config stubs and adapter-install suggestions. |
| `verify_migration` | Compare inventories and optionally execute checks: `manifestId`, `targetPath`, optional `runtimes`, `qa`. |
| `mapping_coverage` | Report mapping metadata coverage and the 80% indicator: `manifestId`. |
| `coverage_by_profile` | Aggregate file-generation progress: `entries: [{ manifestId, targetPath }]`. |
| `migration_status`, `resume` | Inspect file-generation progress/remaining items: `manifestId`, `targetPath`. |
| `mark_resolved` | Save a manual decision: `manifestId`, `decisionId`, `resolution`, `stateDir`. |
| `review_item` | Save an artifact review: `manifestId`, `itemId`, `note`, `stateDir`. |
| `load_manifest`, `list_manifests` | Restore/list checkpoints: `stateDir`, plus `manifestId` for loading. |
| `list_doc_pages`, `get_doc_page` | List documentation slugs or retrieve a page/link using `slug`. |
| `cli_command` | Look up a suggested ZinTrust command using `task`. |

All bulk `generate_*` tools accept `manifestId`, `targetPath`, and optional `overwrite` (default `false`).

## What still needs manual migration

| Area | Boundary |
| --- | --- |
| Controllers and services | Controller handlers are placeholders; arbitrary PHP business logic is not translated. |
| Routes and middleware | Review controller/action matching, resource-route expansion, groups/prefixes, custom middleware, and authentication semantics. |
| Models | Review table names, timestamp defaults, casts, relationship arguments, scopes, accessors/mutators, and model events. Complex relationships can remain review notes. |
| Database migrations | Review schema-alter operations, column modifiers/defaults, precision, foreign keys, indexes, timestamps, and rollback behavior against the real database. Never run generated migrations blindly. |
| Jobs and schedules | Implement processors and task bodies; verify retries, queue configuration, cron/timezone semantics, and registration in the target app. |
| Auth and integrations | Passport, Sanctum, Fortify, MFA, policies, notifications, mail, and broadcasts require explicit implementation and integration tests. |
| Framework extensions | Providers, FormRequests, custom middleware, third-party packages, AI/vector features, and monitoring are not comprehensively converted. |

`mapping_coverage` measures the presence of mapping metadata relative to reported manual decisions, **not translated business logic or test coverage**. Generation progress checks file presence, not correctness or review completion. An 80% indicator is not an acceptance criterion for deployment.

Documentation tools return published links when local documentation is unavailable. The npm package does not bundle the full ZinTrust documentation.

## Filesystem access and trust

Static scanning skips symlinks, non-PHP files, and default excluded paths (`vendor`, `node_modules`, `.git`, `storage`). It limits individual files to 2 MiB and accepted files to 10,000, reporting scan warnings. This is path filtering, **not an operating-system sandbox or a guarantee of secret removal**: PHP files can contain credentials.

Generation rejects overlapping source/target roots and paths escaping the target app. Checkpoints must be outside the source repository. These protections do not replace backups or review of your assistant's tool calls.

Artisan inspection boots your Laravel app; verification boots your ZinTrust app. Application boot code and service providers can have side effects. Run these optional operations only on trusted code and with appropriate development credentials. Runtime inspection redacts common secret-key fields, but does not guarantee removal of every sensitive value.

The server has no hosted inference endpoint. Your MCP client controls what source snippets and tool results are sent to its AI provider; check that client's privacy and retention settings.

## JavaScript and TypeScript API

```bash
npm install @zintrust/laravel-to-zintrust
```

```ts
import {
  analyzeProject,
  createMigrationPlan,
  generateModel,
  saveManifest,
} from '@zintrust/laravel-to-zintrust';

const source = '/absolute/path/legacy-app';
const manifest = analyzeProject(source);
saveManifest(manifest, '/absolute/path/migration-state', source);
createMigrationPlan(manifest);

const model = manifest.items.find((item) => item.kind === 'model');
if (model !== undefined) {
  const result = generateModel(
    manifest,
    model.id,
    '/absolute/path/migrated-app',
    false
  );
  // Review result.errors, result.skipped, and result.needsReview before proceeding.
}
```

The optional `@zintrust/laravel-to-zintrust/register` export provides `LaravelMigrateCommand` and `registerLaravelMigrationCommand` for a custom ZinTrust CLI bootstrap. Load that export in the CLI process before command discovery to enable `zin migrate-laravel <repoPath>`, with optional `--target <path>` and `--state-dir <path>`. Installing the package alone does not enable that command. The standalone MCP analyzer does not require `@zintrust/core`; generation and CLI integration require the appropriate ZinTrust app/CLI.

## Troubleshooting

| Symptom | Action |
| --- | --- |
| Server appears idle | Expected for stdio; connect it through an MCP client rather than passing a repo path to the executable. |
| Client cannot start `npx` | Confirm Node 22.12+ is on the client's PATH; use an absolute executable path if needed. |
| Unknown `manifestId` | Reanalyze or load its saved checkpoint after a server restart. |
| Target preflight fails | Use a separate ZinTrust app with `@zintrust/core`, `config/`, and `routes/api.ts`. |
| File skipped | Review the existing file; use `overwrite: true` only when you intend to replace it. |
| Artisan unavailable | Continue with static analysis, or install the source app's PHP/Composer dependencies before explicitly requesting inspection. |
| Verification fails or times out | Inspect command details, check target dependencies/configuration, and run the relevant CLI/health checks directly. |
| Mapping is incomplete | Keep the flagged artifact as a manual migration task; do not treat confidence or coverage as proof of parity. |

## Documentation and support

- [Laravel migration guide](https://zintrust.com/laravel-migration)
- [ZinTrust documentation](https://zintrust.com)
- [Report an issue](https://github.com/ZinTrust/zintrust/issues)

MIT licensed.
