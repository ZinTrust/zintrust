# Changelog

## 2026-12-22

### Core

- Skip constructing the default in-memory `bulletproof` middleware when a project supplies a `route.bulletproof` override in `config/middleware.ts`. In production this removes the spurious per-process nonce warning emitted for a default middleware instance that is immediately replaced and never registered.
- Add a regression test in `tests/unit/config/middleware.skipPaths.coverage.test.ts` verifying the default `BulletproofAuthMiddleware.create` is not called when overridden.

## 2026-11-30

### Core

- Fix `JwtAuthMiddleware` swallowing downstream errors: `await next()` now runs outside the token-verification `try/catch`, so errors from route handlers and later middleware propagate to `ErrorHandlerMiddleware` (500 with request ID / trace) instead of being logged as `JWT verification failed` and returned as `401 invalid_token`. Token verification, session checks and context hydration keep their existing 401 behavior, with an explicit early return in the catch.
- Add `tests/unit/middleware/JwtAuthMiddleware.downstream-errors.test.ts` covering downstream error propagation, the success path, expired/malformed tokens, inactive sessions, and session-store failures during verification.

## 2026-09-14

### Core

- Allow-list QueryBuilder FTS5 `MATCH` / `NOT MATCH` so `Model.where` / `Model.query()` can search SQLite and D1 FTS5 indexes without raw SQL. Values stay bound (`"body" MATCH ?`).
- Add `whereMatch` / `whereNotMatch` on `IQueryBuilder` and `DefinedModel` static helpers.
- Gate `MATCH` to sqlite-family dialects (`sqlite`, `d1`, `d1-remote`); other dialects throw a database error.
- Document FTS query-language sanitization (bound string is still FTS syntax) in `docs/query-builder.md`, `docs/models.md`, `docs/security.md`, and `docs/package-db-sqlite.md`.

### Core

- Add D1 `RETURNING` clause support for `INSERT / UPDATE / DELETE` statements
- Add `.return()` method to QueryBuilder for capturing returned rows from mutating statements
- Fix D1 proxy and adapter to detect `RETURNING` and use `.all()` instead of `.run()` for statements with `RETURNING`
- Add docs: `docs/query-builder.md` (QueryBuilder `.return()` API), `docs/models.md` (model integration), `docs/database-advanced.md` (D1 RETURNING support)

## 2026-07-17

### Core

- Expand QueryBuilder structured SQL surface (no free-form fragments):
  - `whereExists` / `whereNotExists` + subquery `from` + `whereColumn` / `whereNotNull`
  - Multi-term join ON via `AND` strings or `join(table, (on) => on.on(…))` / `leftJoin`
  - `groupBy(...columns)` with existing allow-listed aggregate `select` expressions
  - `latestPer(partition, { orderBy, alias? })` (`ROW_NUMBER` window wrap for latest-per-group)
  - Join-aware `paginate` totals (`COUNT(DISTINCT <table>.id)` or `countDistinct` option; subquery counts for `groupBy` / `latestPer`)
- Align **type surface** with runtime APIs so IDEs/TS stop false-missing methods:
  - `DefinedModel` static helpers now include `whereNotNull`, `whereColumn`, exists helpers, `from`, `groupBy`, `latestPer`, and `join`/`leftJoin` as `JoinOnInput`
  - Re-export `IJoinOnBuilder`, `JoinOnInput`, `LatestPerOptions`, and `DefinedModel` from `@zintrust/core`, `@zintrust/core/orm`, `@zintrust/core/runtime`, and `@zintrust/core/database`
  - Compile-time fixture `src/orm/QueryBuilderTypeSurface.fixture.ts` + unit smoke test
- Document the APIs with examples in `docs/query-builder.md`, `docs/models.md`, and `docs/security.md`.

## 2026-07-01

### Core

- Fix `performModelSave` dirty-fields snapshot timing: observer-driven and mutator side-effect sibling columns now persist on UPDATE. Previously, `dirtyFields` was captured before `saving`/`updating` observers ran, so any `setAttribute` call inside a pre-persist hook was invisible to the UPDATE persist step. The fix runs observers first, then merges the tracked dirty set with an `attrs`-vs-`original` diff for UPDATE paths. CREATE paths are unaffected (inserts already write the full `attrs` object).

## 2026-06-13

### Core v2.6.0

- Add `WORKER_DRAIN_QUEUES` env allowlist: only the listed queues are drained when set.
- Add `WORKER_DRAIN_EXCLUDE_QUEUES` env denylist: listed queues are always skipped during drain.
- Both vars accept comma-separated queue names and are resolved inside `resolveDrainTargets`.

### queue-monitor v2.4.7

- Add `recoverActiveJob` to `QueueDriver` interface with both BullMQ and Redis-RPC implementations.
- Add `POST /api/recover-active/:queue/:jobId` endpoint to manually recover stale active jobs.
- Add `RecoverActiveJobResult` type (exported from the package public surface).
- Add `QUEUE_MONITOR_RECOVER_ACTIVE_LOCK_MS` env var (default `30000`) to control the BullMQ lock TTL used during recovery.
- Add amber "Recover" button in the dashboard for active jobs; clicking it calls the recover endpoint and reflects the result inline.
- Document new env var in `docs/config-queue.md` and `docs/queue-monitor.md`.

## 2026-02-07

- Add processor spec resolution for URL and file path specs.
- Add worker active status support and inactive filtering.
- Add processor spec validation and cache controls.
