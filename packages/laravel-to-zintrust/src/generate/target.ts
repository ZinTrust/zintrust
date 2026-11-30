import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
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
export const preflightTarget = (targetPath: string): TargetApp => {
  const root = realpathSync(targetPath);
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

export const safeTargetPath = (root: string, relative: string): string => {
  const target = path.resolve(root, relative);
  const inside = path.relative(root, target);
  if (inside === '..' || inside.startsWith(`..${path.sep}`) || path.isAbsolute(inside)) {
    throw new TypeError(`Target path escapes the app directory: ${relative}`);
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
