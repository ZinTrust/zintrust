import { spawnSync, type SpawnSyncReturns } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import type { Manifest } from './types.js';
import { zinUri } from './uri.js';

const COMMAND_TIMEOUT_MS = 30_000;
const RUNTIME_TIMEOUT_MS = 6_000;

export interface RouteDiff {
  expected: number;
  actual: number;
  missing: string[];
}

export interface ScheduleDiff {
  expected: number;
  actual: number;
  missing: string[];
}

export interface CommandCheck {
  ok: boolean;
  status: string;
  detail: string;
}

export interface VerificationResult {
  passed: boolean;
  routes: RouteDiff;
  schedules: ScheduleDiff;
  node: CommandCheck;
  workers: CommandCheck;
  qa: CommandCheck;
  errors: string[];
}

const zinBinary = (targetPath: string): string => {
  const local = path.join(targetPath, 'node_modules', '.bin', 'zin');
  return existsSync(local) ? local : 'zin';
};

const runZin = (targetPath: string, args: readonly string[], timeout: number): SpawnSyncReturns<string> =>
  spawnSync(zinBinary(targetPath), [...args], {
    cwd: targetPath,
    encoding: 'utf8',
    timeout,
    maxBuffer: 4 * 1024 * 1024,
    env: { PATH: process.env.PATH ?? '', HOME: process.env.HOME ?? '' },
  });

const parseJson = (text: string): unknown => {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    const openings = [text.indexOf('{'), text.indexOf('[')].filter((index) => index >= 0);
    const first = Math.min(...openings);
    const lastBrace = Math.max(text.lastIndexOf('}'), text.lastIndexOf(']'));
    if (!Number.isFinite(first) || lastBrace < first) return undefined;
    try {
      return JSON.parse(text.slice(first, lastBrace + 1)) as unknown;
    } catch {
      return undefined;
    }
  }
};

const records = (value: unknown): Record<string, unknown>[] =>
  Array.isArray(value) ? value.filter((item): item is Record<string, unknown> => typeof item === 'object' && item !== null) : [];

const normalPath = (value: string): string => {
  let end = value.length;
  while (end > 1 && value[end - 1] === '/') end -= 1;
  return value.slice(0, end);
};

const expectedRoutes = (manifest: Manifest): string[] =>
  manifest.items
    .filter((item) => item.kind === 'route')
    .map((item) => {
      const details = item.details ?? {};
      return `${String(details.verb ?? 'GET')} ${normalPath(zinUri(String(details.uri ?? '')))}`;
    });

const actualRoutes = (payload: unknown): string[] | undefined => {
  const root = parseJson(String(payload));
  const routes = typeof root === 'object' && root !== null && !Array.isArray(root)
    ? (root as Record<string, unknown>).routes
    : root;
  if (!Array.isArray(routes)) return undefined;
  const rows = records(routes);
  if (rows.length !== routes.length || rows.some((row) => typeof row.method !== 'string' || typeof row.path !== 'string')) {
    return undefined;
  }
  return rows.map((row) => `${String(row.method)} ${normalPath(String(row.path))}`);
};

const normalizedName = (value: string): string => value.replace(/[^a-zA-Z0-9]/g, '_').toLowerCase();

const expectedSchedules = (manifest: Manifest): string[] =>
  manifest.items
    .filter((item) => item.kind === 'schedule')
    .map((item) => normalizedName(String((item.details ?? {}).expression ?? item.source.symbol ?? '')));

const actualSchedules = (payload: unknown): string[] | undefined => {
  const root = parseJson(String(payload));
  if (!Array.isArray(root)) return undefined;
  const rows = records(root);
  if (rows.length !== root.length || rows.some((row) => typeof row.name !== 'string')) return undefined;
  return rows.map((row) => normalizedName(String(row.name)));
};

const missing = (expected: string[], actual: string[]): string[] => {
  const present = new Set(actual);
  return expected.filter((entry) => !present.has(entry));
};

const commandCheck = (result: SpawnSyncReturns<string>): CommandCheck => {
  const output = `${result.stdout ?? ''}\n${result.stderr ?? ''}`;
  if (result.error === undefined && result.status === 0) {
    return { ok: true, status: 'ok', detail: output.slice(-500) };
  }
  return {
    ok: false,
    status: result.error === undefined ? `exit:${String(result.status)}` : 'error',
    detail: `${output}\n${result.error?.message ?? ''}`.slice(-500),
  };
};

const smoke = (targetPath: string, args: readonly string[]): CommandCheck => {
  const result = runZin(targetPath, args, RUNTIME_TIMEOUT_MS);
  return commandCheck(result);
};

const skipped = (): CommandCheck => ({ ok: true, status: 'skipped', detail: '' });

const runtimeChecks = (targetPath: string, enabled: boolean): { node: CommandCheck; workers: CommandCheck } => {
  if (!enabled) return { node: skipped(), workers: skipped() };
  return { node: smoke(targetPath, ['s']), workers: smoke(targetPath, ['s', '--wg']) };
};

const qaCheck = (targetPath: string, enabled: boolean): CommandCheck => {
  if (!enabled) return skipped();
  const result = runZin(targetPath, ['qa'], COMMAND_TIMEOUT_MS);
  return commandCheck(result);
};

const isPassed = (
  routes: RouteDiff,
  schedules: ScheduleDiff,
  node: CommandCheck,
  workers: CommandCheck,
  qa: CommandCheck,
  errors: string[]
): boolean =>
  routes.missing.length === 0 &&
  schedules.missing.length === 0 &&
  node.ok &&
  workers.ok &&
  qa.ok &&
  errors.length === 0;

/** Diff generated expectations against the target app, then optionally smoke-test both runtimes. */
export const verifyMigration = (
  manifest: Manifest,
  targetPath: string,
  options: { runtimes?: boolean; qa?: boolean } = {}
): VerificationResult => {
  const errors: string[] = [];
  const routeRun = runZin(targetPath, ['routes', '--json'], COMMAND_TIMEOUT_MS);
  const scheduleRun = runZin(targetPath, ['schedule:list', '--json'], COMMAND_TIMEOUT_MS);
  if (routeRun.error !== undefined) errors.push(`routes: ${routeRun.error.message}`);
  if (scheduleRun.error !== undefined) errors.push(`schedule:list: ${scheduleRun.error.message}`);
  if (routeRun.status !== 0) errors.push(`routes exited with status ${String(routeRun.status)}`);
  if (scheduleRun.status !== 0) errors.push(`schedule:list exited with status ${String(scheduleRun.status)}`);
  const wantRoutes = expectedRoutes(manifest);
  const wantSchedules = expectedSchedules(manifest);
  const parsedRoutes = actualRoutes(routeRun.stdout ?? '');
  const parsedSchedules = actualSchedules(scheduleRun.stdout ?? '');
  if (parsedRoutes === undefined) errors.push('routes did not return a JSON route list');
  if (parsedSchedules === undefined) errors.push('schedule:list did not return a JSON schedule list');
  const gotRoutes = parsedRoutes ?? [];
  const gotSchedules = parsedSchedules ?? [];
  const routes: RouteDiff = {
    expected: wantRoutes.length,
    actual: gotRoutes.length,
    missing: missing(wantRoutes, gotRoutes),
  };
  const schedules: ScheduleDiff = {
    expected: wantSchedules.length,
    actual: gotSchedules.length,
    missing: missing(wantSchedules, gotSchedules),
  };
  const runtimes = runtimeChecks(targetPath, options.runtimes !== false);
  const qa = qaCheck(targetPath, options.qa === true);
  return {
    passed: isPassed(routes, schedules, runtimes.node, runtimes.workers, qa, errors),
    routes,
    schedules,
    node: runtimes.node,
    workers: runtimes.workers,
    qa,
    errors,
  };
};
