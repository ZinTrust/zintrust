import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { analyzeProject, generateAuthAndPolicies, markResolved } from '../src/index.js';
import type { Manifest } from '../src/types.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const fixture = path.join(here, 'fixtures', 'laravel-6');
const created: string[] = [];

const temp = (prefix: string): string => {
  const root = mkdtempSync(path.join(tmpdir(), prefix));
  created.push(root);
  return root;
};

const makeTarget = (): string => {
  const root = temp('l2z-auth-target-');
  writeFileSync(path.join(root, 'package.json'), JSON.stringify({ dependencies: { '@zintrust/core': '*' } }));
  mkdirSync(path.join(root, 'config'));
  mkdirSync(path.join(root, 'routes'));
  writeFileSync(path.join(root, 'routes', 'api.ts'), 'export function registerRoutes(): void {}\n');
  return root;
};

const authManifest = (): Manifest => {
  const base = analyzeProject(fixture);
  return {
    ...base,
    items: [
      ...base.items,
      {
        id: 'config:auth',
        kind: 'config',
        legacyPath: 'config/auth.php',
        source: { file: 'config/auth.php', symbol: 'auth' },
        target: { path: 'config/auth.ts', symbol: 'auth' },
        mapping: 'Auth config becomes JWT middleware keys',
        confidence: 'low',
        warnings: [],
        docs: [],
      },
      {
        id: 'policy:PostPolicy',
        kind: 'policy',
        legacyPath: 'app/Policies/PostPolicy.php',
        source: { file: 'app/Policies/PostPolicy.php', symbol: 'PostPolicy' },
        target: { path: 'app/Policies/PostPolicy.ts', symbol: 'PostPolicy' },
        mapping: 'Policy becomes a frozen-object authorization stub',
        confidence: 'low',
        warnings: ['needs review'],
        docs: [],
      },
    ],
    manualDecisions: [
      ...base.manualDecisions,
      { id: 'package:laravel/passport', reason: 'Passport needs manual review', detail: '^11.0' },
    ],
  };
};

afterEach(() => {
  while (created.length > 0) {
    const root = created.pop();
    if (root !== undefined) rmSync(root, { recursive: true, force: true });
  }
});

describe('M4 auth and policy generation', () => {
  it('generates JWT setup and policy stubs with unresolved package decisions', () => {
    const target = makeTarget();
    const result = generateAuthAndPolicies(authManifest(), target, false);
    expect(result.written).toContain('app/Auth/AuthSetup.ts');
    expect(result.written).toContain('app/Policies/PostPolicy.ts');
    const setup = readFileSync(path.join(target, 'app/Auth/AuthSetup.ts'), 'utf8');
    expect(setup).toContain('NEEDS REVIEW');
    expect(setup).toContain('JwtManager.signAccessToken');
    expect(setup).toContain("bulletproof: 'bulletproof'");
    expect(setup).not.toContain('class ');
    const policy = readFileSync(path.join(target, 'app/Policies/PostPolicy.ts'), 'utf8');
    expect(policy).toContain('Object.freeze');
    expect(policy).not.toContain('class ');
    expect(
      result.needsReview.some(
        (entry) => entry.file === 'package:laravel/passport' &&
          entry.warnings.includes('NEEDS REVIEW: unresolved auth decision')
      )
    ).toBe(true);
  });

  it('reflects recorded resolutions in review output', () => {
    const target = makeTarget();
    const state = temp('l2z-auth-state-');
    const manifest = authManifest();
    expect(markResolved(manifest, 'package:laravel/passport', 'use JWT', state, fixture).updated).toBe(true);
    const result = generateAuthAndPolicies(manifest, target, false);
    expect(
      result.needsReview.some(
        (entry) => entry.file === 'package:laravel/passport' &&
          entry.warnings.includes('Resolved: use JWT')
      )
    ).toBe(true);
  });

  it('writes nothing when there is no auth signal', () => {
    const target = makeTarget();
    expect(generateAuthAndPolicies(analyzeProject(fixture), target, false).written).toEqual([]);
  });
});
