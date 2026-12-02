import { existsSync, lstatSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import path from 'node:path';

export interface TargetApp {
  root: string;
}

export interface WriteResult {
  path: string;
  status: 'written' | 'overwritten' | 'skipped';
  reason?: string;
}

const readPackageJson = (file: string): Record<string, unknown> => {
  try {
    return JSON.parse(readFileSync(file, 'utf8')) as unknown as Record<string, unknown>;
  } catch {
    return {};
  }
};

const declaresCore = (pkg: Record<string, unknown>): boolean => {
  for (const key of ['dependencies', 'devDependencies']) {
    const section = pkg[key];
    if (typeof section !== 'object' || section === null) continue;
    if ('@zintrust/core' in (section as Record<string, unknown>)) return true;
  }
  return false;
};

/** Require an existing `zin new` app; never invent or overwrite a target scaffold. */
export const preflightTarget = (targetPath: string, sourcePath?: string): TargetApp => {
  const root = realpathSync(targetPath);
  if (sourcePath !== undefined) {
    const source = realpathSync(sourcePath);
    if (!pathEscapes(source, root) || !pathEscapes(root, source)) {
      throw new TypeError('Target app and Laravel source repository must not overlap');
    }
  }
  const packageFile = path.join(root, 'package.json');
  if (!existsSync(packageFile)) throw new TypeError('Target must be an existing zin app (package.json missing)');
  if (!declaresCore(readPackageJson(packageFile))) {
    throw new TypeError('Target must declare @zintrust/core in package.json');
  }
  if (!existsSync(path.join(root, 'config'))) throw new TypeError('Target must have a config/ directory');
  if (!existsSync(path.join(root, 'routes', 'api.ts'))) {
    throw new TypeError('Target must have routes/api.ts');
  }
  return { root };
};

const pathEscapes = (root: string, candidate: string): boolean => {
  const relative = path.relative(root, candidate);
  return relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative);
};

const assertInsideRoot = (root: string, candidate: string, label: string): void => {
  if (pathEscapes(root, candidate)) {
    throw new TypeError(`Target path escapes the app directory: ${label}`);
  }
};

export const safeTargetPath = (root: string, relative: string): string => {
  const canonicalRoot = realpathSync(root);
  const target = path.resolve(canonicalRoot, relative);
  assertInsideRoot(canonicalRoot, target, relative);
  const parts = path.relative(canonicalRoot, target).split(path.sep).filter((part) => part !== '');
  let current = canonicalRoot;
  for (const part of parts) {
    current = path.join(current, part);
    let stat: ReturnType<typeof lstatSync> | undefined;
    try {
      stat = lstatSync(current);
    } catch {
      stat = undefined;
    }
    if (stat === undefined) break;
    if (!stat.isSymbolicLink()) continue;
    let real: string;
    try {
      real = realpathSync(current);
    } catch {
      throw new TypeError(`Target path escapes the app directory: ${relative}`);
    }
    assertInsideRoot(canonicalRoot, real, relative);
    current = real;
  }
  return target;
};

export const writeGenerated = (
  root: string,
  relative: string,
  content: string,
  overwrite: boolean
): WriteResult => {
  const target = safeTargetPath(root, relative);
  const existed = existsSync(target);
  if (existed && !overwrite) {
    return { path: relative, status: 'skipped', reason: 'File exists; pass overwrite to replace it' };
  }
  mkdirSync(path.dirname(target), { recursive: true });
  writeFileSync(target, content, 'utf8');
  return { path: relative, status: existed ? 'overwritten' : 'written' };
};
