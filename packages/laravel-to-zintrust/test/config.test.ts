import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { analyzeProject, generateConfigAndAdapters } from '../src/index.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const fixture = path.join(here, 'fixtures', 'laravel-6');
const created: string[] = [];

const makeTarget = (): string => {
  const root = mkdtempSync(path.join(tmpdir(), 'l2z-config-'));
  created.push(root);
  writeFileSync(path.join(root, 'package.json'), JSON.stringify({ dependencies: { '@zintrust/core': '*' } }));
  mkdirSync(path.join(root, 'config'));
  mkdirSync(path.join(root, 'routes'));
  writeFileSync(path.join(root, 'routes', 'api.ts'), 'export function registerRoutes(): void {}\n');
  return root;
};

afterEach(() => {
  while (created.length > 0) {
    const root = created.pop();
    if (root !== undefined) rmSync(root, { recursive: true, force: true });
  }
});

describe('M4 config and adapter generation', () => {
  it('generates driver config stubs with plugin hints', () => {
    const base = analyzeProject(fixture);
    const names = ['cache', 'queue', 'filesystems', 'app'];
    const manifest = {
      ...base,
      items: [
        ...base.items,
        ...names.map((name) => ({
          id: `config:${name}`,
          kind: 'config' as const,
          legacyPath: `config/${name}.php`,
          source: { file: `config/${name}.php`, symbol: name },
          target: { path: `config/${name}.ts`, symbol: name },
          mapping: 'Laravel config becomes config/*.ts via Env accessors',
          confidence: 'low' as const,
          warnings: [],
          docs: [],
        })),
      ],
    };
    const target = makeTarget();
    const result = generateConfigAndAdapters(manifest, target, false);
    expect(result.written).toEqual(['config/cache.ts', 'config/queue.ts', 'config/filesystems.ts']);
    const cache = readFileSync(path.join(target, 'config/cache.ts'), 'utf8');
    expect(cache).toContain("Env.get('CACHE_DRIVER', 'memory')");
    expect(cache).toContain('NEEDS REVIEW');
    expect(cache).not.toContain('class ');
    expect(result.needsReview.some((entry) =>
      entry.warnings.some((warning) => warning.includes('driver:cache-redis'))
    )).toBe(true);
    expect(result.needsReview.some((entry) =>
      entry.warnings.some((warning) => warning.includes('driver:queue-redis'))
    )).toBe(true);
  });
});
