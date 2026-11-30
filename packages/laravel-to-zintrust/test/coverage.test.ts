import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { analyzeProject, generationCoverageByProfile, generateModel, mappingCoverage } from '../src/index.js';
import type { Manifest } from '../src/types.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const fixture = (version: number): string => path.join(here, 'fixtures', `laravel-${version}`);
const created: string[] = [];
const VERSIONS = [6, 7, 8, 9, 10, 11, 12, 13] as const;

const makeTarget = (): string => {
  const root = mkdtempSync(path.join(tmpdir(), 'l2z-coverage-'));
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

describe('M3 mapping coverage gate', () => {
  for (const version of VERSIONS) {
    it(`maps at least 80% of Laravel ${version} artifacts`, () => {
      const coverage = mappingCoverage(analyzeProject(fixture(version)));
      expect(coverage.gate).toBe(true);
      expect(coverage.percent).toBeGreaterThanOrEqual(80);
      expect(coverage.major).toBe(version);
    });
  }

  it('fails the gate when unsupported constructs dominate', () => {
    const manifest = analyzeProject(fixture(6));
    const sparse: Manifest = {
      ...manifest,
      items: manifest.items.slice(0, 1),
      manualDecisions: [...manifest.manualDecisions, { id: 'x', reason: 'x', detail: 'x' }],
    };
    expect(mappingCoverage(sparse).gate).toBe(false);
  });
});

describe('M3 generation coverage by profile', () => {
  it('groups generated coverage by Laravel profile', () => {
    const entries: Array<{ manifest: Manifest; targetPath: string }> = [];
    for (const version of [6, 7, 13] as const) {
      const manifest = analyzeProject(fixture(version));
      const target = makeTarget();
      for (const item of manifest.items.filter((candidate) => candidate.kind === 'model')) {
        expect(generateModel(manifest, item.id, target, false).errors).toEqual([]);
      }
      entries.push({ manifest, targetPath: target });
    }
    const profiles = generationCoverageByProfile(entries);
    expect(profiles.map((entry) => entry.profile)).toEqual(['classic-6/7', 'slim-13']);
    expect(profiles[0]?.manifests).toBe(2);
    expect(profiles[0]?.generated).toBe(8);
    expect(profiles[1]?.generated).toBe(4);
    expect(profiles.every((entry) => entry.total > entry.generated)).toBe(true);
  });
});
