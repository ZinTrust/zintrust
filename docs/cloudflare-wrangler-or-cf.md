# Cloudflare tooling: Wrangler or `cf`

ZinTrust supports Cloudflare Workers projects that use either Wrangler or the
`cf` CLI. The runtime is unaffected: both CLIs deploy the same Worker code, and
ZinTrust reads bindings through `Env` at runtime.

The rule is **one Cloudflare CLI per project**. Wrangler does not read
`cloudflare.config.ts`, and `cf` should not run `dev`, `build`, or `deploy` in a
project that still has a Wrangler configuration. Keeping both files leads to two
diverging sources of truth.

## Which CLI does a project use?

ZinTrust detects the project type in this order:

| Project files                                              | Detected CLI                                                                  |
| ---------------------------------------------------------- | ----------------------------------------------------------------------------- |
| `cloudflare.config.ts` only                                | `cf`                                                                          |
| `wrangler.jsonc`, `wrangler.json`, or `wrangler.toml` only | Wrangler                                                                      |
| Both kinds                                                 | Ambiguous: commands fail and ask you to remove one or pass an explicit config |
| Neither                                                    | No Cloudflare project; existing commands keep their Wrangler defaults         |

An explicit `--config` / `--wrangler-config` path overrides detection.

Local state also differs:

- Wrangler: `.wrangler/state` (D1 SQLite files under
  `.wrangler/state/v3/d1/miniflare-D1DatabaseObject`)
- `cf`: `.cloudflare/state`, or the directory passed with `--persist-to`

## Using `cf`

1. Keep a clean Git worktree; `cf migrate` may rewrite configuration and
   package files.
2. Preview the migration:

   ```bash
   npx cf migrate --dry-run
   ```

3. Run it only if the preview is acceptable, then resolve the
   `TODO(@cloudflare)` comments in the generated `cloudflare.config.ts`.
4. Remove the old Wrangler file so detection stays unambiguous.
5. Use `cf dev` (or `zin s --cf`), `cf deploy`, and `cf d1 ...` for that project.

`cf migrate` can also update `package.json` and the lockfile. Review those
changes separately from application code.

> **Workspace note:** `cf migrate` refuses to run in the root of an npm
> workspace. ZinTrust's root `package.json` declares `packages/*` workspaces, so
> the root Worker must stay on Wrangler unless the repository layout changes.
> Run `cf migrate` inside a standalone package instead; `packages/zintrust-mcp`
> is migrated this way.
>
> In a workspace package, `cf` needs a Cloudflare build tool declared in that
> package. Prefer `@cloudflare/vite-plugin` + `vite` (with a `vite.config.ts`)
> over Wrangler; `cf` resolves those hoisted dependencies from the workspace
> root. Keep any Wrangler file needed by the Vitest/Miniflare harness under a
> non-project name (for example `wrangler.test.jsonc`) so it is not mistaken for
> the project's Cloudflare CLI configuration. Validate the result with
> `cf deploy --dry-run` before deploying.

## Using Wrangler

Wrangler remains the default and the fully supported path for ZinTrust's
Cloudflare commands:

```bash
npm run dev:kv
npm run deploy:wk
zin s --wg
```

If a project has `cloudflare.config.ts` and no Wrangler config,
`zin s --wg` fails with a message pointing at `cf dev`.

## Current support matrix

| Feature                                                   | Wrangler                        | `cf`                                                                  |
| --------------------------------------------------------- | ------------------------------- | --------------------------------------------------------------------- |
| Deploy the Worker                                         | Yes                             | Yes, via `cf deploy`                                                  |
| Local development                                         | `zin s --wg`                    | `zin s --cf` (or `cf dev`)                                            |
| Proxy scaffolding (`proxy:d1`, `proxy:kv`, `proxy:email`) | Edits `wrangler.jsonc`          | Refuses and explains; edit `cloudflare.config.ts` manually            |
| D1 binding resolution from config                         | Yes                             | Not yet; `cloudflare.config.ts` is evaluated by `cf`, not by ZinTrust |
| `zin s --wg`                                              | Yes                             | Fails with a hint to use `zin s --cf` or `cf dev`                     |
| `zin s --cf`                                              | Fails with a hint to use `--wg` | Yes                                                                   |

## Why `cf` config is not parsed

`cloudflare.config.ts` is a TypeScript module. It can use imports, functions,
environment variables, builder helpers such as `bindings.d1(...)`, and
`cf-worker` import attributes. Static parsing would be unreliable, and evaluating
it requires `cf`'s own loader. ZinTrust therefore detects the file but does not
execute it; use the `cf` CLI for configuration-dependent operations.

## Migrating a project back to Wrangler

Delete `cloudflare.config.ts` and the files generated by `cf migrate`
(`wrangler.config.ts` is generated by `cf`, not a normal Wrangler config), then
restore or recreate `wrangler.jsonc` with the Worker name, entrypoint, and
bindings.
