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

const redact = (text: string): string =>
  text
    .split('\n')
    .map((line) => {
      const lower = line.toLowerCase();
      if (SECRET_KEYS.some((key) => lower.includes(key))) return '[redacted]';
      return line;
    })
    .join('\n')
    .slice(0, 20000);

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
  return redact(result.stdout ?? '');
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
