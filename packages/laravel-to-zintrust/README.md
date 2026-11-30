# @zintrust/laravel-to-zintrust

Read-only Laravel analyzer and local MCP server for ZinTrust. Point it at a Laravel repository to get an honest inventory, a Laravel → ZinTrust mapping for each artifact, and a list of constructs that need a human decision. It never writes to the Laravel source repo, and it does not generate code yet.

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
| `list_doc_pages`, `get_doc_page`, `cli_command` | Offline docs and CLI helpers; full doc text is also available from the docs MCP server |

## Design notes

- Parsing uses `php-parser` with an explicit PHP version; a parse failure retries at PHP 8.5 and records a warning instead of silently skipping code.
- Source access is sandboxed: real paths only, symlinks skipped, `.env`/`vendor`/`node_modules`/`.git` excluded, 2 MB per file and 10,000 files cap.
- Version detection prefers `composer.lock`, then the `composer.json` constraint, then layout heuristics (legacy `app/User.php` → L6; slim `bootstrap/app.php` without `app/Console/Kernel.php` → L11+).
- Manifest checkpoints are written atomically to an explicit `stateDir` outside the Laravel repo; they are never written into the source tree.
- Doc slugs have one source of truth (`src/docs.ts`); `scripts/check-mcp-doc-allowlist.mjs` verifies the docs server mirror.
- Fixtures in `test/fixtures/laravel-{6,8,10,12,13}` are synthetic. Real-app validation is opt-in via `ZINTRUST_REAL_APPS`.

Code generation and verification are not included in this package yet.
