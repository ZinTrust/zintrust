import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { analyzeProject, detectLaravelVersion, parsePhp } from '../src/index.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const fixturePath = (name: string): string => path.join(here, 'fixtures', name);
const VERSIONS = [6, 7, 8, 9, 10, 11, 12, 13] as const;

interface Expected {
  major: number;
  profile: string;
  skeleton: string;
  counts: Record<string, number>;
  manualDecisions: number;
  parseWarnings: number;
}

const expectedOf = (version: number): Expected =>
  JSON.parse(readFileSync(path.join(fixturePath(`laravel-${version}`), 'expected.json'), 'utf8')) as Expected;

const hashTree = (root: string): string => {
  const hash = createHash('sha256');
  const walk = (directory: string): void => {
    for (const entry of readdirSync(directory).sort()) {
      const full = path.join(directory, entry);
      if (statSync(full).isDirectory()) {
        walk(full);
        continue;
      }
      hash.update(path.relative(root, full));
      hash.update(readFileSync(full));
    }
  };
  walk(root);
  return hash.digest('hex');
};

describe('M0 version detection', () => {
  for (const version of VERSIONS) {
    it(`detects Laravel ${version} from composer.json and layout`, () => {
      const expected = expectedOf(version);
      const info = detectLaravelVersion(fixturePath(`laravel-${version}`));
      expect(info.major).toBe(expected.major);
      expect(info.profile).toBe(expected.profile);
      expect(info.skeleton).toBe(expected.skeleton);
      expect(info.evidence.length).toBeGreaterThan(0);
    });
  }

  it('reports unknown when there is no Laravel signal', () => {
    const info = detectLaravelVersion(here);
    expect(info.major).toBe(0);
    expect(info.profile).toBe('unknown');
  });
});

describe('M0 inventory', () => {
  for (const version of VERSIONS) {
    it(`matches hand-labelled counts for Laravel ${version} within 5%`, () => {
      const expected = expectedOf(version);
      const manifest = analyzeProject(fixturePath(`laravel-${version}`));
      for (const [kind, count] of Object.entries(expected.counts)) {
        const actual = manifest.summary[kind] ?? 0;
        expect(Math.abs(actual - count)).toBeLessThanOrEqual(Math.max(1, Math.floor(count * 0.05)));
      }
      expect(manifest.manualDecisions).toHaveLength(expected.manualDecisions);
      expect(manifest.parseWarnings).toHaveLength(expected.parseWarnings);
      expect(manifest.summary.files).toBeGreaterThan(0);
    });
  }

  it('extracts columns and keys from anonymous migrations', () => {
    for (const version of [10, 12, 13]) {
      const manifest = analyzeProject(fixturePath(`laravel-${version}`));
      const migration = manifest.items.find(
        (item) => item.kind === 'migration' && item.source.symbol === 'posts'
      );
      expect(migration).toBeDefined();
      const details = migration?.details ?? {};
      const columns = details.columns;
      expect(Array.isArray(columns)).toBe(true);
      const names = (columns as Array<{ name: string }>).map((column) => column.name);
      expect(names).toContain('id');
      expect(names).toContain('user_id');
      expect(names).toContain('title');
      expect(details.anonymousClass).toBe(true);
    }
  });

  it('surfaces Laravel 13 attributes and packages as manual decisions', () => {
    const manifest = analyzeProject(fixturePath('laravel-13'));
    const ids = manifest.manualDecisions.map((decision) => decision.id);
    expect(ids).toContain('package:laravel/ai');
    expect(ids.some((id) => id.startsWith('attribute:Middleware'))).toBe(true);
    expect(ids.some((id) => id.startsWith('attribute:Tries'))).toBe(true);
  });

  it('never writes to the source repository', () => {
    for (const version of VERSIONS) {
      const fixture = fixturePath(`laravel-${version}`);
      const before = hashTree(fixture);
      analyzeProject(fixture);
      expect(hashTree(fixture)).toBe(before);
    }
  });
});

describe('M0 PHP parser coverage', () => {
  it('parses PHP 7.2 through 8.5 syntax without suppression', () => {
    const cases: ReadonlyArray<{ version: string; code: string }> = [
      { version: '7.2', code: '<?php class A { public function f() { return $this->g(); } }' },
      { version: '7.4', code: '<?php class A { private ?string $name = null; }' },
      { version: '8.0', code: '<?php function f(int|string $x): int|string { return $x; }' },
      { version: '8.1', code: "<?php enum Status: string { case Active = 'active'; }" },
      { version: '8.3', code: '<?php class A { public const int MAX = 10; }' },
      { version: '8.4', code: '<?php class A { public string $n { get => $this->v; } }' },
      { version: '8.5', code: '<?php $x = "a" |> strtoupper(...);' },
    ];
    for (const testCase of cases) {
      const outcome = parsePhp(testCase.code, testCase.version, 'probe.php');
      expect(outcome.ast.kind).toBe('program');
      expect(outcome.warning).toBeUndefined();
    }
  });

  it('falls back to PHP 8.5 with a warning for newer syntax', () => {
    const outcome = parsePhp('<?php $x = "a" |> strtoupper(...);', '8.3', 'probe.php');
    expect(outcome.ast.kind).toBe('program');
    expect(outcome.warning).toContain('PHP 8.5 fallback');
  });
});
