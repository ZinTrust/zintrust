import { lstatSync, readFileSync, readdirSync, realpathSync } from 'node:fs';
import path from 'node:path';

export interface ScannedFile {
  rel: string;
  abs: string;
  source: string;
}

export interface ScanResult {
  files: ScannedFile[];
  warnings: string[];
}

const DEFAULT_INCLUDE: readonly string[] = Object.freeze([
  'app/**/*.php',
  'routes/**/*.php',
  'database/**/*.php',
  'config/**/*.php',
  'bootstrap/**/*.php',
]);

const DEFAULT_EXCLUDE: readonly string[] = Object.freeze([
  '**/vendor/**',
  '**/node_modules/**',
  '**/.git/**',
  '**/storage/**',
]);

const MAX_FILES = 10000;
const MAX_FILE_BYTES = 2 * 1024 * 1024;

const escapeRegex = (value: string): string => value.replace(/[.+^${}()|[\]\\]/g, '\\$&');

const globToRegExp = (glob: string): RegExp => {
  let pattern = '';
  for (let index = 0; index < glob.length; index += 1) {
    const char = glob[index] ?? '';
    if (char === '*') {
      if (glob[index + 1] === '*') {
        if (glob[index + 2] === '/') {
          pattern += '(?:.*/)?';
          index += 2;
        } else {
          pattern += '.*';
          index += 1;
        }
      } else {
        pattern += '[^/]*';
      }
      continue;
    }
    if (char === '?') {
      pattern += '[^/]';
      continue;
    }
    pattern += escapeRegex(char);
  }
  return new RegExp(`^${pattern}$`);
};

const matchesAny = (relative: string, patterns: readonly string[]): boolean =>
  patterns.some((pattern) => globToRegExp(pattern).test(relative));

const isInside = (root: string, target: string): boolean => {
  const relative = path.relative(root, target);
  return relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
};

/**
 * Scan PHP sources. `extraExclude` is added to the sandbox defaults
 * (`vendor`, `node_modules`, `.git`, `storage`); it does not replace them.
 */
export const scanPhpFiles = (
  repoPath: string,
  include: readonly string[] = DEFAULT_INCLUDE,
  extraExclude: readonly string[] = []
): ScanResult => {
  const exclude = [...DEFAULT_EXCLUDE, ...extraExclude];
  const root = realpathSync(repoPath);
  const files: ScannedFile[] = [];
  const warnings: string[] = [];
  const walk = (directory: string): void => {
    for (const entry of readdirSync(directory)) {
      const absolute = path.join(directory, entry);
      const relative = path.relative(root, absolute).split(path.sep).join('/');
      const info = lstatSync(absolute);
      if (info.isSymbolicLink()) continue;
      if (info.isDirectory()) {
        if (matchesAny(relative, exclude)) continue;
        walk(absolute);
        continue;
      }
      if (!entry.endsWith('.php') || !matchesAny(relative, include)) continue;
      if (matchesAny(relative, exclude)) continue;
      if (info.size > MAX_FILE_BYTES) {
        warnings.push(`Skipped ${relative}: larger than ${MAX_FILE_BYTES} bytes`);
        continue;
      }
      if (files.length >= MAX_FILES) {
        warnings.push(`Stopped scanning after ${MAX_FILES} files`);
        return;
      }
      if (!isInside(root, absolute)) continue;
      files.push({ rel: relative, abs: absolute, source: readFileSync(absolute, 'utf8') });
    }
  };
  walk(root);
  files.sort((left, right) => left.rel.localeCompare(right.rel));
  return { files, warnings };
};
