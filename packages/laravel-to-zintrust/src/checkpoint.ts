import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { Manifest } from './types.js';

const MANIFESTS_DIR = 'manifests';
const SAFE_ID = /^[a-zA-Z0-9_-]+$/;

/** Resolve symlinks even when the leaf path does not exist yet (e.g. macOS /var -> /private/var). */
const canonicalPath = (target: string): string => {
  let current = path.resolve(target);
  const tail: string[] = [];
  while (!existsSync(current) && path.dirname(current) !== current) {
    tail.unshift(path.basename(current));
    current = path.dirname(current);
  }
  return path.join(existsSync(current) ? realpathSync(current) : current, ...tail);
};

const resolveStateDir = (stateDir: string, repoPath: string): string => {
  const resolved = path.resolve(stateDir);
  const relative = path.relative(realpathSync(repoPath), canonicalPath(resolved));
  const inside = relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
  if (inside) throw new TypeError('stateDir must not be inside the Laravel source repository');
  return resolved;
};

/** Atomically persist a manifest outside the Laravel source repo. */
export const saveManifest = (manifest: Manifest, stateDir: string, repoPath: string): string => {
  if (!SAFE_ID.test(manifest.manifestId)) throw new TypeError('Unsafe manifestId');
  const directory = path.join(resolveStateDir(stateDir, repoPath), MANIFESTS_DIR);
  mkdirSync(directory, { recursive: true });
  const target = path.join(directory, `${manifest.manifestId}.json`);
  const temporary = `${target}.${process.pid}.tmp`;
  writeFileSync(temporary, JSON.stringify(manifest, null, 2), 'utf8');
  renameSync(temporary, target);
  return target;
};

export const loadManifest = (manifestId: string, stateDir: string): Manifest | undefined => {
  if (!SAFE_ID.test(manifestId)) return undefined;
  const file = path.join(path.resolve(stateDir), MANIFESTS_DIR, `${manifestId}.json`);
  if (!existsSync(file)) return undefined;
  return JSON.parse(readFileSync(file, 'utf8')) as unknown as Manifest;
};

export interface StoredManifest {
  manifestId: string;
  path: string;
  savedAt: string;
}

export const listManifests = (stateDir: string): StoredManifest[] => {
  const directory = path.join(path.resolve(stateDir), MANIFESTS_DIR);
  if (!existsSync(directory)) return [];
  return readdirSync(directory)
    .filter((file) => file.endsWith('.json'))
    .map((file): StoredManifest => {
      const full = path.join(directory, file);
      return {
        manifestId: file.slice(0, -'.json'.length),
        path: full,
        savedAt: statSync(full).mtime.toISOString(),
      };
    })
    .sort((left, right) => left.manifestId.localeCompare(right.manifestId));
};
