import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { generateIntegrations } from '../src/index.js';
import type { ArtifactKind, Manifest, ManifestItem } from '../src/types.js';

const created: string[] = [];

const item = (kind: ArtifactKind, name: string): ManifestItem => ({
  id: `${kind}:${name}`,
  kind,
  legacyPath: `app/${name}.php`,
  source: { file: `app/${name}.php`, symbol: name },
  target: { path: `app/${name}.ts`, symbol: name },
  mapping: `${kind} mapping`,
  confidence: 'low',
  warnings: ['needs review'],
  docs: [],
});

const makeTarget = (): string => {
  const root = mkdtempSync(path.join(tmpdir(), 'l2z-integrations-'));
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

describe('M4 integration stubs', () => {
  it('generates frozen-object stubs and lists manual decisions for review', () => {
    const root = makeTarget();
    const source = mkdtempSync(path.join(tmpdir(), 'l2z-source-'));
    created.push(source);
    const manifest: Manifest = {
      manifestId: 'test',
      source: {
        root: source,
        frameworkVersion: '13.0',
        major: 13,
        profile: 'slim-13',
        phpMin: '8.3',
        skeleton: 'slim',
        evidence: [],
      },
      summary: {},
      items: [
        item('policy', 'PostPolicy'),
        item('event', 'PostCreated'),
        item('listener', 'SendPostNotification'),
        item('notification', 'WelcomeNotification'),
        item('mail', 'WelcomeMail'),
        item('broadcast', 'PostBroadcast'),
      ],
      manualDecisions: [{ id: 'package:laravel/passport', reason: 'Passport needs manual review', detail: '^11.0' }],
      parseWarnings: [],
    };
    const result = generateIntegrations(manifest, root, false);
    expect(result.written).toHaveLength(6);
    expect(result.needsReview.some((entry) => entry.file === 'package:laravel/passport')).toBe(true);
    for (const file of result.written) {
      const content = readFileSync(path.join(root, file), 'utf8');
      expect(content).toContain('NEEDS REVIEW');
      expect(content).toContain('Object.freeze');
      expect(content).not.toContain('class ');
    }
  });
});
