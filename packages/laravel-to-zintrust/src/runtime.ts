import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';

const SECRET_KEYS: readonly string[] = Object.freeze([
  'password',
  'token',
  'secret',
  'api_key',
  'apikey',
  'authorization',
]);

const MAX_OUTPUT_CHARS = 20000;
const REDACTED = '[redacted]';

const isSecretKey = (key: string): boolean => {
  const lower = key.toLowerCase();
  return SECRET_KEYS.some((part) => lower.includes(part));
};

const redactValue = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(redactValue);
  if (typeof value === 'object' && value !== null) {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([key, child]) => [
        key,
        isSecretKey(key) ? REDACTED : redactValue(child),
      ])
    );
  }
  return value;
};

const jsonSlice = (text: string): string | undefined => {
  const starts = [text.indexOf('{'), text.indexOf('[')].filter((index) => index >= 0);
  if (starts.length === 0) return undefined;
  const first = Math.min(...starts);
  const last = Math.max(text.lastIndexOf('}'), text.lastIndexOf(']'));
  return last > first ? text.slice(first, last + 1) : undefined;
};

/** Mask secret-valued fields in JSON, or whole lines that look secret in plain text. */
export const redactSecrets = (text: string): string => {
  const slice = jsonSlice(text);
  if (slice !== undefined) {
    try {
      return JSON.stringify(redactValue(JSON.parse(slice) as unknown)).slice(0, MAX_OUTPUT_CHARS);
    } catch {
      // Fall through to line-based redaction.
    }
  }
  return text
    .split('\n')
    .map((line) => (SECRET_KEYS.some((key) => line.toLowerCase().includes(key)) ? REDACTED : line))
    .join('\n')
    .slice(0, MAX_OUTPUT_CHARS);
};

export interface RuntimeInfo {
  available: boolean;
  reason?: string;
  routes?: string;
  schedule?: string;
}

const runArtisan = (root: string, args: readonly string[]): string | undefined => {
  const artisan = path.join(root, 'artisan');
  if (!existsSync(artisan) || !existsSync(path.join(root, 'vendor'))) return undefined;
  const result = spawnSync('php', ['artisan', ...args], {
    cwd: root,
    encoding: 'utf8',
    timeout: 10000,
    env: { PATH: process.env.PATH ?? '', HOME: process.env.HOME ?? '' },
    maxBuffer: 1024 * 1024,
  });
  if (result.error !== undefined || result.status !== 0) return undefined;
  return redactSecrets(result.stdout ?? '');
};

/** Optional read-only artisan introspection. Static analysis never depends on it. */
export const inspectRuntime = (repoPath: string): RuntimeInfo => {
  const root = path.resolve(repoPath);
  const routes = runArtisan(root, ['route:list', '--json']);
  const schedule = runArtisan(root, ['schedule:list']);
  if (routes === undefined && schedule === undefined) {
    return { available: false, reason: 'PHP, artisan or vendor/ is unavailable; static analysis only' };
  }
  return { available: true, routes, schedule };
};
