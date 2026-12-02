# ZinTrust repository rules

This is the canonical contributor and coding-agent rule set for this repository.
Tool-specific instruction files should point here, not maintain competing copies.
Read any additional `AGENTS.md` in the area you change and preserve its scoped guidance.

Use the actual implementation, package manifests, TypeScript configuration, ESLint
configuration, and formatter configuration to verify APIs and commands. If guidance
conflicts with those sources, report and correct the stale guidance rather than
inventing an API or changing runtime behavior to match an old example.

## Scope and repository layout

- `src/`: framework implementation; changes here are framework contributions.
- `app/`, `routes/`, `config/`, `database/`: application code and configuration.
- `bin/`, `src/cli/`: CLI entry points and command implementations.
- `packages/`: independently packaged adapters, features, and tools.
- `tests/` and package test directories: automated tests.
- `docs/`: public documentation. `docs/AGENTS.md` is also a published guide for
  developers building consumer applications; it does not replace this contributor guide.
- `.github/`: CI, repository metadata, and the development skill entry point.

Keep changes surgical. Preserve unrelated work and established naming, localization,
module boundaries, and public behavior. Reuse existing helpers and implementations.
Do not introduce a new abstraction, dependency, configuration option, or generated
file when the existing mechanism meets the requirement.

## Local-only plans and public content

- Keep the entire `plans/` directory local and ignored by Git.
- Do not add negated ignore rules, force-add plans, or publish planning documents.
- Keep scratch reports and temporary investigation artifacts out of tracked source.
- Package READMEs must contain public developer information: installation,
  configuration, examples, supported behavior, limitations, and public support links.
  Exclude internal plans, private application references, milestone claims, and
  maintainer-only procedures.
- Do not claim publication, deployment, full migration support, or successful
  verification without evidence. Distinguish scaffolds and stubs from working features.

## Runtime and dependencies

- Shared runtime code must work on Node (`zin s`) and Cloudflare Workers
  (`zin s --wg`). Flag runtime-specific changes before implementing them.
- Node-only CLI tools and packages, such as the local Laravel analyzer, have
  different runtime boundaries. Do not pull their filesystem/process dependencies
  into Worker-compatible code.
- Use Node 22.12+ for development, consistent with the CI Node 22 line and current
  CLI dependencies. Check the relevant package's manifest and dependency engines
  before promising support for an older runtime.
- Use the repository's installed TypeScript, Vitest, ESLint, and Prettier versions;
  do not pin instructions to an obsolete major version.
- Use existing package-manager scripts. Restore dependencies only when required
  by manifest changes or a missing-dependency failure. Keep lockfile changes scoped.
- Do not regenerate or commit ignored build output, plugin stubs, environment
  files, or deployment artifacts as a side effect of unrelated work.

## TypeScript and module style

- Spell the brand **ZinTrust** in prose, documentation, and comments. Preserve
  actual identifiers and package names, including `ZintrustError` and `@zintrust/*`.
- Use plain functions, factories, and `Object.freeze` namespaces in `src/`,
  `app/`, `routes/`, and `bin/`; do not introduce classes there.
- Maintain strict types. Prefer proper interfaces, type guards, and `unknown`
  narrowing over explicit `any`, unsafe casts, or non-null assertions.
- In framework/application source, use aliases defined in `tsconfig.json`.
  Independent packages and tests may use local relative imports where their
  configuration allows them.
- Consumer code must use public `@zintrust/core` exports or appropriate public
  subpaths, not imports into the framework's internal source tree. Prefer narrow
  exports where the surrounding code and runtime boundary require them.
- Use shared utilities from `src/helper/index.ts` (`@helper/index`) instead of
  duplicating them. Check helper semantics: legacy `isEmpty`/`isNull` behavior is
  not interchangeable with ordinary JavaScript nullish checks.
- Use `import type` for type-only dependencies. Keep functions small and follow
  the surrounding module's public API and error conventions.
- Follow `.prettierrc.json`: two spaces, single quotes, semicolons, and a
  100-column formatting target. ESLint's configured line limit is 120 with its
  documented exceptions. Do not impose a conflicting editor-specific style.
- Comment only non-obvious intent; do not narrate self-explanatory code.

## Imports, errors, logging, and configuration

- Runtime-agnostic code imports Node functionality through the existing
  `@node-singletons/*` wrappers. Native `node:*` imports belong only in areas
  explicitly designed for Node, such as CLI tooling, scripts, or Node-only packages.
- Use `ErrorFactory.*` from `@exceptions/ZintrustError` in framework/application
  code. Raw error constructors are allowed only where existing scope-specific
  rules explicitly permit them; a Node-only module is not a blanket exemption.
- Use `Logger.*` from `@config/logger`, not `console.*`, in framework/application
  code. Follow the established output conventions in CLI tools and scripts.
- Surface failures clearly. Do not hide operational errors with broad catches,
  silent defaults, or success-shaped fallback results.
- Use `Env` and the existing configuration layer rather than scattered
  `process.env` reads in runtime code. Validate untrusted input at boundaries.
- Never commit credentials or secrets. Do not log tokens, passwords,
  authorization headers, private source data, or sensitive configuration.
- Clean up resources, subprocesses, timers, event listeners, and temporary files.

For optional `@zintrust/*` imports that must survive both Node and Workers startup,
preserve the approved two-step pattern: probe with a static import in `tryImport`,
then retry with the concatenated package specifier. Do not replace it with a
`??=` fallback chain or a different loading scheme.

```ts
const tryImport = async <T>(load: () => Promise<T>): Promise<T | undefined> => {
  try {
    return await load();
  } catch {
    return undefined;
  }
};

const loadQueueRedis = async (): Promise<unknown> => {
  const first = await tryImport(() => import('@zintrust/queue-redis'));
  if (first !== undefined) return first;
  return import('@zintrust/' + 'queue-redis').catch(() => undefined);
};
```

This fallback is for an explicitly optional integration, not general error suppression.

## Framework patterns

- Routing lives in `src/routes/Router.ts`, not `src/routing/Router.ts`.
  Register routes with the current `Router` API; middleware metadata uses
  registered string keys. Verify group, resource, and route-parameter behavior
  against the implementation before generating or changing routes.
- Controllers use factory functions and frozen namespaces. Validate request data
  and preserve intended response status codes and shapes.
- Models use `Model.define`; relationships are instance helpers on `IModel`.
  Verify actual methods, supported casts, schema operations, and driver
  capabilities rather than copying an unverified example.
- Validation uses the existing `Schema` and `Validator` APIs. Middleware-backed
  handlers must read the validated body through the existing helpers.
- Register jobs, workers, schedules, middleware, and adapters using the target
  application's established registries and configuration. Creating a file alone
  does not prove that the application will load or run it.
- Preserve database atomicity and driver-specific behavior. Test unsupported
  schema/transaction operations instead of assuming every adapter supports them.
- Suitable reference modules include `src/routes/Router.ts`,
  `src/config/logger.ts`, `src/orm/Model.ts`, and `src/validation/Validator.ts`.

## Tests and verification

- Use Vitest and existing test files/patterns. Root configuration discovers
  `tests/**/*.test.ts` and `packages/**/*.test.ts`; root setup is
  `tests/vitest.setup.ts`. Check package-specific runner configuration too.
- Internal tests should exercise the checkout implementation. Consumer/package
  tests should exercise public package exports where that is their purpose.
  Do not mistake importing TypeScript source for testing published build output.
- Mock logging and external services where needed. Restore environment changes,
  mocks, temporary directories, and other shared state. Reset module caches when
  testing environment-dependent initialization.
- Add focused behavioral regression tests for changes and relevant edge cases.
  Do not add tests that merely restate constants or framework behavior.
- Run the smallest relevant test selection, type-check, build, and lint commands.
  Documentation-only edits need link/configuration checks rather than runtime tests.
  Broaden validation when targeted results or the change's scope justify it.

Common commands, run from the repository root:

```bash
npm test -- <test-path-or-filter>
npm run type-check
npm run lint
npm run lint:strict
npm run test:coverage
npm run -s coverage:patch
npm run core:build:dist
```

Check the relevant package's scripts before selecting a package command; names
such as `typecheck` and `type-check` differ. Before pushing, satisfy the existing
Husky/CI gates, including patch coverage and distribution-file checks. `zin qa`
is the broader lint/type-check/test/Sonar workflow, not a substitute for checking
the exact behavior changed. Report failures, skips, and unverified claims honestly.

## CLI and documentation

- CLI entry points include `bin/zin.ts` and `bin/z.ts`; command definitions are
  under `src/cli/commands/`. Verify names/options there or with current CLI help.
- Current scaffolding uses `zin add <type> <name>`; do not carry forward
  unverified `zin make:*` examples.
- Use the current plugin registry for adapter installation and the appropriate
  package README for runtime-specific setup. Do not duplicate exhaustive lists
  of APIs, adapters, aliases, or version numbers in agent rules.
- Update documentation directly affected by a behavior change and keep it
  consistent with the public implementation. When changing the docs website,
  verify the page's actual navigation/build configuration rather than assuming
  an old site configuration path still exists.
- Follow existing issue/PR templates when preparing repository contributions.
  Keep this guide authoritative and tool-specific entry points minimal.
