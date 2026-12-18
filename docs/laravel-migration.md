# Migrating Laravel applications to ZinTrust

Turn your Laravel PHP backend into a TypeScript API that runs on Cloudflare. The Laravel-to-ZinTrust MCP analyzes your app, maps every migration, model and route, and generates reviewable ZinTrust scaffolds — no PHP is executed, and nothing changes until you approve it. It is deliberately two-phase: analysis never changes the Laravel repository, and generation writes only into an existing ZinTrust app you already created with `zin new`.

## What it inventories

- Eloquent models, relationships, casts, hidden/fillable fields and soft deletes
- Migrations, including anonymous migrations from Laravel 11+
- Routes, middleware, controllers and FormRequests
- Queued jobs, schedules, events, policies, notifications, mail and broadcasts
- Auth packages and framework features that need a human decision

Every artifact carries a confidence level, a source snippet, a target path, a plain-language Laravel → ZinTrust mapping, doc links and warnings. Unsupported constructs are reported instead of guessed.

## How it works

1. **Analyze.** Point the tool at a Laravel repository. Version detection uses `composer.lock`, `composer.json` and directory layout, so Laravel 6 through 13 are handled with the same output shape.
2. **Review mappings.** Inspect each artifact and record decisions for anything the tool flagged. Manifests can be checkpointed outside the source repo and resumed later.
3. **Generate.** Generate models, migrations, controllers, routes, jobs, workers, schedules, auth setup, policies and integration stubs into the target ZinTrust app. Generated files contain a `NEEDS REVIEW` header showing the source file, target file and mapping beside the code. Passport, Sanctum, Fortify and 2FA setups stay as recorded manual decisions.
4. **Verify.** Compare expected routes and schedules against `zin routes --json` and `zin schedule:list --json`. Optional runtime/QA checks invoke `zin s`, `zin s --wg`, and `zin qa`; timeouts fail rather than proving readiness. Check both runtimes independently with HTTP health checks and application tests. `mapping_coverage` measures mapping metadata, not translated business logic; `coverage_by_profile` measures file-generation progress, not correctness. Neither 80% indicator proves migration completeness.

## Safety rules

- Static analysis does not execute PHP or write source files. Scanning filters paths and skips symlinks and vendor directories; this is not an OS sandbox, and PHP source can contain secrets.
- A target must be an existing ZinTrust app; nothing is scaffolded automatically.
- The target and source roots must not overlap. Existing generated destinations are skipped unless `overwrite` is set; route generation can still patch `routes/api.ts` to register the generated routes.
- Generated code follows the ZinTrust conventions: plain TypeScript, `@zintrust/core` imports, factory functions instead of classes, and no runtime-specific branches.
- Optional Artisan inspection and verification execute trusted application code, which can have boot-time side effects. Review tool access and your MCP client's handling of source snippets.

## Running it

Use Node.js 22.12 or newer. No source checkout or global installation is required:

```bash
claude mcp add laravel-to-zintrust -- npx -y @zintrust/laravel-to-zintrust@4.7.3
```

The public MCP Registry listing is `io.github.ZinTrust/laravel-to-zintrust` version `4.7.3`, viewable at <https://registry.modelcontextprotocol.io/?q=laravel-to-zintrust>.

For Claude Desktop or Cursor (`.cursor/mcp.json`), use:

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

VS Code uses `.vscode/mcp.json` with a different shape:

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

The command waits for MCP messages over stdio. Provide the absolute Laravel repository path as `repoPath` to `analyze_laravel_project`, not as a command-line argument. Use `stateDir` outside the source repository to checkpoint progress; after a server restart, call `load_manifest` before using its ID again. Pin a reviewed published package version in client configurations when reproducibility matters.

## Migration boundaries

Controllers, job processors, policies, configuration, and integrations include scaffolds or review stubs, not translated business logic. Review resource/group routes, middleware semantics, model casts/relationships, schema-alter operations, foreign keys, column modifiers, schedules/timezones, and adapter registration manually. Passport, Sanctum, Fortify, MFA, AI/vector features, providers, and third-party integrations are not comprehensively converted.

Never deploy generated code or run generated database migrations without reviewing the diff, testing the target schema, and verifying behavior with representative application tests. The [package README](https://www.npmjs.com/package/@zintrust/laravel-to-zintrust) contains setup, tool arguments, a step-by-step workflow, JavaScript API usage, and troubleshooting.
