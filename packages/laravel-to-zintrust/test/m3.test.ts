import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import {
  analyzeProject,
  generateModel,
  loadManifest,
  markResolved,
  migrationStatus,
  resumePlan,
  reviewItem,
  saveManifest,
  verifyMigration,
} from '../src/index.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const fixture = path.join(here, 'fixtures', 'laravel-6');
const created: string[] = [];

const makeTarget = (routes: string, schedules: string): string => {
  const root = mkdtempSync(path.join(tmpdir(), 'l2z-verify-'));
  created.push(root);
  writeFileSync(path.join(root, 'package.json'), JSON.stringify({ dependencies: { '@zintrust/core': '*' } }));
  mkdirSync(path.join(root, 'config'));
  mkdirSync(path.join(root, 'routes'));
  mkdirSync(path.join(root, 'node_modules', '.bin'), { recursive: true });
  writeFileSync(path.join(root, 'routes', 'api.ts'), 'export function registerRoutes(): void {}\n');
  const script = [
    '#!/bin/sh',
    'case "$1" in',
    `  routes) echo '${routes}' ;;`,
    `  schedule:list) echo '${schedules}' ;;`,
    '  *) echo ok ;;',
    'esac',
  ].join('\n');
  const bin = path.join(root, 'node_modules', '.bin', 'zin');
  writeFileSync(bin, script);
  chmodSync(bin, 0o755);
  return root;
};

afterEach(() => {
  while (created.length > 0) {
    const root = created.pop();
    if (root !== undefined) rmSync(root, { recursive: true, force: true });
  }
});

describe('M3 verification', () => {
  it('diffs routes and schedules from the target CLI', () => {
    const routes = JSON.stringify({
      count: 3,
      routes: [
        { method: 'GET', path: '/users' },
        { method: 'POST', path: '/users' },
        { method: 'GET', path: '/users/:id' },
      ],
    });
    const schedules = JSON.stringify([{ name: 'backup:run', intervalMs: 86400000 }]);
    const target = makeTarget(routes, schedules);
    const result = verifyMigration(analyzeProject(fixture), target, { runtimes: false, qa: false });
    expect(result.routes.missing).toEqual([]);
    expect(result.schedules.missing).toEqual([]);
    expect(result.passed).toBe(true);
  });

  it('reports missing routes and schedules instead of passing silently', () => {
    const target = makeTarget(JSON.stringify({ routes: [] }), JSON.stringify([]));
    const result = verifyMigration(analyzeProject(fixture), target, { runtimes: false, qa: false });
    expect(result.routes.missing.length).toBeGreaterThan(0);
    expect(result.schedules.missing).toEqual(['backup_run']);
    expect(result.passed).toBe(false);
  });

  it('smoke-tests both runtimes and QA when requested', () => {
    const target = makeTarget(JSON.stringify({ routes: [] }), JSON.stringify([]));
    const result = verifyMigration(analyzeProject(fixture), target, { runtimes: true, qa: true });
    expect(result.node.ok).toBe(true);
    expect(result.workers.ok).toBe(true);
    expect(result.qa.ok).toBe(true);
  });
});

describe('M3 status, resume and review', () => {
  it('derives coverage from generated files and resumes the rest', () => {
    const target = makeTarget(JSON.stringify({ routes: [] }), JSON.stringify([]));
    const manifest = analyzeProject(fixture);
    const statusBefore = migrationStatus(manifest, target);
    expect(statusBefore.generated).toBe(0);
    expect(resumePlan(manifest, target)).toContain('model:app/User.php:User');
    generateModel(manifest, 'model:app/User.php:User', target, false);
    const statusAfter = migrationStatus(manifest, target);
    expect(statusAfter.generated).toBe(2);
    expect(statusAfter.byKind.model.generated).toBe(1);
    expect(resumePlan(manifest, target)).not.toContain('model:app/User.php:User');
    expect(statusAfter.coveragePercent).toBeGreaterThan(0);
  });

  it('records review decisions and persists them in the checkpoint', () => {
    const stateDir = mkdtempSync(path.join(tmpdir(), 'l2z-review-'));
    created.push(stateDir);
    const reviewFixture = path.join(here, 'fixtures', 'laravel-13');
    const manifest = analyzeProject(reviewFixture);
    saveManifest(manifest, stateDir, reviewFixture);
    const decisionId = manifest.manualDecisions[0]?.id ?? '';
    expect(markResolved(manifest, decisionId, 'manual mapping agreed', stateDir, reviewFixture).updated).toBe(true);
    expect(reviewItem(manifest, 'model:app/Models/User.php:User', 'verified by hand', stateDir, reviewFixture).updated).toBe(true);
    const reloaded = loadManifest(manifest.manifestId, stateDir);
    expect(reloaded?.reviews?.['model:app/Models/User.php:User']).toBe('verified by hand');
    const content = readFileSync(path.join(stateDir, 'manifests', `${manifest.manifestId}.json`), 'utf8');
    expect(content).toContain('manual mapping agreed');
  });

  it('requires every job file and keeps unplanned artifact kinds on the resume list', () => {
    const target = makeTarget(JSON.stringify({ routes: [] }), JSON.stringify([]));
    const manifest = analyzeProject(fixture);
    const jobId = 'job:app/Jobs/SendWelcomeEmail.php:SendWelcomeEmail';
    mkdirSync(path.join(target, 'app', 'Jobs'), { recursive: true });
    writeFileSync(path.join(target, 'app', 'Jobs', 'SendWelcomeEmail.ts'), 'export {}\n');
    expect(migrationStatus(manifest, target).byKind.job?.generated).toBe(0);
    expect(resumePlan(manifest, target)).toContain(jobId);

    mkdirSync(path.join(target, 'app', 'Workers'), { recursive: true });
    writeFileSync(path.join(target, 'app', 'Workers', 'SendWelcomeEmailWorker.ts'), 'export {}\n');
    expect(migrationStatus(manifest, target).byKind.job?.generated).toBe(1);
    expect(resumePlan(manifest, target)).not.toContain(jobId);

    const sample = manifest.items[0];
    expect(sample).toBeDefined();
    if (sample === undefined) return;
    const eventId = 'event:app/Events/PostCreated.php:PostCreated';
    const withEvent = {
      ...manifest,
      items: [
        ...manifest.items,
        {
          ...sample,
          id: eventId,
          kind: 'event' as const,
          target: { path: 'app/Events/PostCreated.ts', symbol: 'PostCreated' },
        },
      ],
    };
    expect(resumePlan(withEvent, target)).toContain(eventId);
  });
});
