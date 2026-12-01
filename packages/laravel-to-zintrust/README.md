# @zintrust/laravel-to-zintrust

Laravel analyzer and local MCP server for ZinTrust. Point it at a Laravel repository to get an honest inventory, a Laravel → ZinTrust mapping for each artifact, and a list of constructs that need a human decision. Analysis is read-only; generation writes only into an existing `zin new` app and marks every generated file for review. The Laravel source repo is never modified.

## Run

```bash
npm run build -w @zintrust/laravel-to-zintrust
node --import tsx packages/laravel-to-zintrust/src/bin.ts   # stdio MCP server
npx vitest run packages/laravel-to-zintrust                 # unit tests
ZINTRUST_REAL_APPS=/path/to/laravel6,/path/to/laravel13 \
  npx vitest run packages/laravel-to-zintrust               # also validate real apps
npm run -s check:mcp-doc-allowlist                          # doc slug sync check
```

Configure an MCP client to launch the built binary `zin-migrate-laravel` (or the tsx command above during development) over stdio.

The package also exports an optional ZinTrust CLI command through `./register` (`zin migrate-laravel <repoPath>`), which analyzes a Laravel repo, optionally checkpoints the manifest with `--state-dir`, and optionally generates into an existing app with `--target`. Import `@zintrust/laravel-to-zintrust/register` from a ZinTrust CLI plugin or registry to enable it.

## Tools

| Tool | Role |
|---|---|
| `detect_laravel_version` | Major version, framework profile, PHP minimum and evidence from `composer.json`/`composer.lock` and layout |
| `analyze_laravel_project` | Deterministic manifest of models, relationships, migrations, routes, jobs, schedules and path-based artifacts |
| `list_artifacts` | Filter the manifest by artifact kind |
| `get_mapping` | Laravel → ZinTrust explanation, source/target snippets, confidence and doc links |
| `find_unsupported` | Packages, attributes and syntax that need a manual decision |
| `inspect_laravel_runtime` | Optional read-only `artisan` introspection with timeout and redaction |
| `load_manifest`, `list_manifests` | Restore and list checkpointed manifests from a state directory |
| `create_migration_plan` | Ordered plan of artifacts to generate |
| `generate_model`, `generate_migration` | Generate one model or migration into the target app |
| `generate_routes_and_controllers` | Generate controllers and `routes/laravel.ts`, then register it in `routes/api.ts` |
| `generate_jobs_and_workers`, `generate_schedules` | Generate queue handlers and scheduled tasks |
| `generate_integrations` | Generate review stubs for policies, events, listeners, notifications, mail and broadcasts |
| `generate_auth_and_policies` | Generate JWT/bulletproof auth setup and policy stubs, with Passport/Sanctum/Fortify/2FA decisions |
| `generate_config_and_adapters` | Generate config stubs and plugin hints for cache, queue, storage, mail and database drivers |
| `verify_migration` | Diff routes/schedules and smoke-test Node, Workers and QA |
| `mapping_coverage`, `coverage_by_profile` | Report mapping coverage (80% gate) and generation coverage by Laravel profile |
| `migration_status`, `resume` | Check generation progress and list what remains |
| `mark_resolved`, `review_item` | Record human decisions and checkpoint them |
| `list_doc_pages`, `get_doc_page`, `cli_command` | Offline docs and CLI helpers; full doc text is also available from the docs MCP server |

## Design notes

- Parsing uses `php-parser` with an explicit PHP version; a parse failure retries at PHP 8.5 and records a warning instead of silently skipping code.
- Source access is sandboxed: real paths only, symlinks skipped, `.env`/`vendor`/`node_modules`/`.git` excluded, 2 MB per file and 10,000 files cap.
- Version detection prefers `composer.lock`, then the `composer.json` constraint, then layout heuristics (legacy `app/User.php` → L6; slim `bootstrap/app.php` without `app/Console/Kernel.php` → L11+).
- Manifest checkpoints are written atomically to an explicit `stateDir` outside the Laravel repo; they are never written into the source tree.
- Doc slugs have one source of truth (`src/docs.ts`); `scripts/check-mcp-doc-allowlist.mjs` verifies the docs server mirror.
- Fixtures in `test/fixtures/laravel-{6,8,10,12,13}` are synthetic. Real-app validation is opt-in via `ZINTRUST_REAL_APPS`.

Generated files carry a `NEEDS REVIEW` header with the source path, target path, Laravel → TypeScript mapping, doc links, confidence and warnings. Existing target files are never replaced unless `overwrite` is explicitly set. Verification (`verify_migration`), checkpoint/resume, human decisions, mapping coverage and per-profile coverage are implemented.

M4 is implemented: auth/policy stubs, config/adapter stubs, CLI `./register`, vector/monitoring manual decisions and publishable package metadata. M3 gates: all eight synthetic fixtures pass the 80% mapping-coverage gate, real-app inventories (Laravel 8, 11 and 12, including the ViZO backend) have zero parse failures, and generated code typechecks inside a real `zin new` app and boots under both `zin s` and `zin s --wg`. The base `zin new` scaffold includes the governance ESLint config, `zin qa` scripts, and template sources that typecheck on their own. Generated migration files are not part of those template fixes.
