import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { toParserVersion } from './php/parse.js';
import type { VersionInfo } from './types.js';

interface ComposerData {
  require?: Record<string, string>;
  'require-dev'?: Record<string, string>;
}

interface LockedPackage {
  name: string;
  version: string;
}

interface LockData {
  packages?: LockedPackage[];
  'packages-dev'?: LockedPackage[];
}

const DEFAULT_PHP: Readonly<Record<number, string>> = Object.freeze({
  6: '7.2',
  7: '7.2',
  8: '7.3',
  9: '8.0',
  10: '8.1',
  11: '8.2',
  12: '8.2',
  13: '8.3',
});

const PROFILES: Readonly<Record<number, string>> = Object.freeze({
  6: 'classic-6/7',
  7: 'classic-6/7',
  8: 'classic-8/9',
  9: 'classic-8/9',
  10: 'classic-10',
  11: 'slim-11/12',
  12: 'slim-11/12',
  13: 'slim-13',
});

const readComposer = (repoPath: string): ComposerData => {
  const file = path.join(repoPath, 'composer.json');
  if (!existsSync(file)) return {};
  try {
    return JSON.parse(readFileSync(file, 'utf8')) as unknown as ComposerData;
  } catch {
    return {};
  }
};

const firstNumber = (value: string | undefined): number | undefined => {
  if (value === undefined) return undefined;
  const match = /\d+/.exec(value);
  if (match === null) return undefined;
  return Number(match[0]);
};

const phpConstraint = (value: string | undefined): string | undefined => {
  if (value === undefined) return undefined;
  const matches = [...value.matchAll(/(\d+)(?:\.(\d+))?/g)];
  if (matches.length === 0) return undefined;
  const versions = matches.map((match) => ({ major: Number(match[1]), minor: Number(match[2] ?? '0') }));
  versions.sort((left, right) => right.major - left.major || right.minor - left.minor);
  const highest = versions[0];
  return highest === undefined ? undefined : `${highest.major}.${highest.minor}`;
};

const readLockedFramework = (repoPath: string): string | undefined => {
  const file = path.join(repoPath, 'composer.lock');
  if (!existsSync(file)) return undefined;
  try {
    const lock = JSON.parse(readFileSync(file, 'utf8')) as unknown as LockData;
    const packages = [...(lock.packages ?? []), ...(lock['packages-dev'] ?? [])];
    const framework = packages.find((item) => item.name === 'laravel/framework');
    return framework?.version;
  } catch {
    return undefined;
  }
};

const lockedMajor = (version: string | undefined): number | undefined => {
  if (version === undefined) return undefined;
  const match = /(\d+)\.(\d+)/.exec(version);
  return match === null ? undefined : Number(match[1]);
};

const hasFile = (repoPath: string, relative: string): boolean => existsSync(path.join(repoPath, relative));

const detectFromLayout = (repoPath: string): number | undefined => {
  if (hasFile(repoPath, 'app/User.php')) return 6;
  if (hasFile(repoPath, 'bootstrap/app.php') && !hasFile(repoPath, 'app/Console/Kernel.php')) return 11;
  if (hasFile(repoPath, 'app/Models')) return 8;
  return undefined;
};

const versionText = (constraint: string | undefined, major: number): string => {
  const match = constraint === undefined ? undefined : /\d+\.\d+(\.\d+)?/.exec(constraint);
  return match?.[0] ?? `${major}.0`;
};

const buildEvidence = (
  repoPath: string,
  constraints: Record<string, string>,
  framework: string | undefined,
  locked: string | undefined,
  hasKernel: boolean,
  major: number,
  inferredFromLayout: boolean
): string[] => {
  const evidence: string[] = [];
  if (locked !== undefined) evidence.push(`composer.lock: laravel/framework ${locked}`);
  if (framework !== undefined) evidence.push(`composer.json: laravel/framework ${framework}`);
  if (constraints.php !== undefined) evidence.push(`composer.json: php ${constraints.php}`);
  if (hasKernel) evidence.push('app/Console/Kernel.php exists');
  if (hasFile(repoPath, 'app/Models')) evidence.push('app/Models/ exists');
  if (hasFile(repoPath, 'app/User.php')) evidence.push('app/User.php exists');
  if (inferredFromLayout) evidence.push('major inferred from directory layout');
  if (major === 0) evidence.push('major not detected; defaults applied');
  return evidence;
};

export const detectLaravelVersion = (repoPath: string): VersionInfo => {
  const composer = readComposer(repoPath);
  const constraints = composer.require ?? {};
  const framework = constraints['laravel/framework'];
  const locked = readLockedFramework(repoPath);
  const fromLock = lockedMajor(locked);
  const fromConstraint = firstNumber(framework);
  const fromLayout = detectFromLayout(repoPath);
  const major = fromLock ?? fromConstraint ?? fromLayout ?? 0;
  const phpMin = phpConstraint(constraints.php) ?? DEFAULT_PHP[major] ?? '7.2';
  const hasKernel = hasFile(repoPath, 'app/Console/Kernel.php');
  const skeleton = hasKernel || major <= 10 ? 'classic' : 'slim';
  const inferred = fromLock === undefined && fromConstraint === undefined && fromLayout !== undefined;
  const evidence = buildEvidence(repoPath, constraints, framework, locked, hasKernel, major, inferred);
  return {
    major,
    version: versionText(locked ?? framework, major),
    profile: PROFILES[major] ?? 'unknown',
    phpMin,
    parserVersion: toParserVersion(phpMin),
    skeleton,
    evidence,
  };
};
