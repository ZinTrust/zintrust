# Migrating Laravel applications to ZinTrust

`@zintrust/laravel-to-zintrust` is a local MCP server that analyzes a Laravel codebase and helps you move it to ZinTrust. It is deliberately two-phase: analysis never changes the Laravel repository, and generation writes only into an existing ZinTrust app you already created with `zin new`.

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
4. **Verify.** Compare expected routes and schedules against `zin routes --json` and `zin schedule:list --json`, then smoke-test `zin s` and `zin s --wg` and run `zin qa`. Use `mapping_coverage` to check that at least 80% of inventoried artifacts have a mechanical mapping, and `coverage_by_profile` to see generation progress per Laravel profile.

## Safety rules

- The Laravel source repo is read-only; source access is sandboxed and skips secrets and vendor directories.
- A target must be an existing ZinTrust app; nothing is scaffolded automatically.
- Existing target files are never replaced unless `overwrite` is explicitly set.
- Generated code follows the ZinTrust conventions: plain TypeScript, `@zintrust/core` imports, factory functions instead of classes, and no runtime-specific branches.

## Running it

```bash
npm run build -w @zintrust/laravel-to-zintrust
node --import tsx packages/laravel-to-zintrust/src/bin.ts
```

Configure an MCP client to launch `zin-migrate-laravel` over stdio. The package README lists every available tool.
