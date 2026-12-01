import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  analyzeProject,
  generateMigration,
  generateModel,
  loadManifest,
  mappingCoverage,
  migrationStatus,
  resumePlan,
  saveManifest,
} from '../src/index.js';

const realApps = (process.env.ZINTRUST_REAL_APPS ?? '')
  .split(',')
  .map((entry) => entry.trim())
  .filter((entry) => entry !== '' && existsSync(entry));
const created: string[] = [];

const makeTarget = (): string => {
  const root = mkdtempSync(path.join(tmpdir(), 'l2z-real-e2e-'));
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

describe.skipIf(realApps.length === 0)('End-to-end subset of a real Laravel app', () => {
  for (const app of realApps) {
    it(`analyzes, generates and resumes a reviewed subset of ${app}`, () => {
      const manifest = analyzeProject(app);
      expect(mappingCoverage(manifest).gate).toBe(true);
      expect(manifest.manualDecisions.filter((decision) => decision.id.startsWith('parse:'))).toEqual([]);

      const target = makeTarget();
      const state = mkdtempSync(path.join(tmpdir(), 'l2z-real-state-'));
      created.push(state);
      const models = manifest.items.filter((item) => item.kind === 'model').slice(0, 2);
      expect(models.length).toBeGreaterThan(0);
      for (const item of models) {
        expect(generateModel(manifest, item.id, target, false).errors).toEqual([]);
      }
      const migration = manifest.items.find((item) => item.kind === 'migration');
      if (migration !== undefined) {
        expect(generateMigration(manifest, migration.id, target, false).errors).toEqual([]);
      }

      for (const file of [...models.map((item) => item.target.path), 'app/Models/index.ts']) {
        if (!existsSync(path.join(target, file))) continue;
        const content = readFileSync(path.join(target, file), 'utf8');
        expect(content).toContain('NEEDS REVIEW');
        expect(content).not.toContain('class ');
        expect(content).not.toContain('console.');
      }

      const checkpoint = saveManifest(manifest, state, app);
      expect(existsSync(checkpoint)).toBe(true);
      const restored = loadManifest(manifest.manifestId, state);
      expect(restored?.items.length).toBe(manifest.items.length);
      const status = migrationStatus(manifest, target);
      expect(status.generated).toBeGreaterThan(0);
      expect(resumePlan(manifest, target)).not.toContain(models[0]?.id ?? '');
    });
  }
});
