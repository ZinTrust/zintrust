import {
  closeSync,
  constants,
  existsSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  readdirSync,
  realpathSync,
  renameSync,
  statSync,
  unlinkSync,
  writeSync,
} from 'node:fs';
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

/** True when `candidate` lives in `root`. `..state` is a child directory, not a parent segment. */
const isInsideRoot = (root: string, candidate: string): boolean => {
  const relative = path.relative(root, canonicalPath(candidate));
  return (
    relative === '' ||
    (relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative))
  );
};

const assertOutsideRepository = (candidate: string, repoPath: string): void => {
  if (isInsideRoot(realpathSync(repoPath), candidate)) {
    throw new TypeError('stateDir must not be inside the Laravel source repository');
  }
};

const resolveStateDir = (stateDir: string, repoPath: string): string => {
  const resolved = path.resolve(stateDir);
  assertOutsideRepository(resolved, repoPath);
  return resolved;
};

const exclusiveFlags = (): number =>
  constants.O_CREAT |
  constants.O_EXCL |
  constants.O_WRONLY |
  (typeof constants.O_NOFOLLOW === 'number' ? constants.O_NOFOLLOW : 0);

/** Create a new file without following a pre-existing symlink at the same path. */
const writeExclusiveFile = (file: string, contents: string): void => {
  const flags = exclusiveFlags();
  const openNew = (): number => {
    try {
      return openSync(file, flags, 0o600);
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code !== 'EEXIST' && code !== 'ELOOP') throw error;
      const stat = lstatSync(file);
      if (!stat.isSymbolicLink() && !stat.isFile()) throw error;
      unlinkSync(file);
      return openSync(file, flags, 0o600);
    }
  };
  const fd = openNew();
  try {
    writeSync(fd, contents);
  } finally {
    closeSync(fd);
  }
};

/** Atomically persist a manifest outside the Laravel source repo. */
export const saveManifest = (manifest: Manifest, stateDir: string, repoPath: string): string => {
  if (!SAFE_ID.test(manifest.manifestId)) throw new TypeError('Unsafe manifestId');
  const directory = path.join(resolveStateDir(stateDir, repoPath), MANIFESTS_DIR);
  mkdirSync(directory, { recursive: true });
  assertOutsideRepository(directory, repoPath);
  const target = path.join(directory, `${manifest.manifestId}.json`);
  assertOutsideRepository(target, repoPath);
  const temporary = `${target}.${process.pid}.tmp`;
  writeExclusiveFile(temporary, JSON.stringify(manifest, null, 2));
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
