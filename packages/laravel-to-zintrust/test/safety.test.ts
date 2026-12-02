import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { analyzeProject, generateModel, redactSecrets, saveManifest } from '../src/index.js';
import { preflightTarget, safeTargetPath, writeGenerated } from '../src/generate/target.js';
import { scanPhpFiles } from '../src/scan.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const fixture = path.join(here, 'fixtures', 'laravel-6');
const created: string[] = [];

const temp = (prefix: string): string => {
  const root = mkdtempSync(path.join(tmpdir(), prefix));
  created.push(root);
  return root;
};

afterEach(() => {
  while (created.length > 0) {
    const root = created.pop();
    if (root !== undefined) rmSync(root, { recursive: true, force: true });
  }
});

describe('M3 source sandboxing', () => {
  it('skips symlinks, vendor paths and large files while scanning PHP', () => {
    const repo = temp('l2z-repo-');
    const outside = temp('l2z-outside-');
    mkdirSync(path.join(repo, 'app'));
    mkdirSync(path.join(repo, 'vendor'));
    writeFileSync(path.join(repo, 'app', 'User.php'), '<?php class User {}');
    writeFileSync(path.join(repo, 'vendor', 'Ignored.php'), '<?php class Ignored {}');
    writeFileSync(path.join(outside, 'Leak.php'), '<?php class Leak {}');
    symlinkSync(path.join(outside, 'Leak.php'), path.join(repo, 'app', 'Leak.php'));
    symlinkSync(outside, path.join(repo, 'leak-dir'));
    writeFileSync(path.join(repo, 'app', 'Huge.php'), `<?php // ${'x'.repeat(2 * 1024 * 1024)}`);

    const result = scanPhpFiles(repo);
    expect(result.files.map((file) => file.rel)).toEqual(['app/User.php']);
    expect(result.warnings.some((warning) => warning.includes('Huge.php'))).toBe(true);
  });

  it('keeps default exclusions when the caller adds one more', () => {
    const repo = temp('l2z-repo-');
    mkdirSync(path.join(repo, 'app'));
    mkdirSync(path.join(repo, 'vendor'));
    mkdirSync(path.join(repo, 'secret'));
    writeFileSync(path.join(repo, 'app', 'User.php'), '<?php class User {}');
    writeFileSync(path.join(repo, 'vendor', 'Ignored.php'), '<?php class Ignored {}');
    writeFileSync(path.join(repo, 'secret', 'Hidden.php'), '<?php class Hidden {}');

    const result = scanPhpFiles(repo, ['**/*.php'], ['**/secret/**']);
    expect(result.files.map((file) => file.rel)).toEqual(['app/User.php']);
  });
});

describe('M3 checkpoint safety', () => {
  it('refuses state directories inside the source repo, including symlinked ones', () => {
    const repo = temp('l2z-repo-');
    const manifest = analyzeProject(fixture);
    expect(() => saveManifest(manifest, path.join(repo, 'state'), repo)).toThrow(/source repository/);

    const inner = path.join(repo, 'inner');
    mkdirSync(inner);
    const alias = path.join(temp('l2z-alias-'), 'alias');
    symlinkSync(inner, alias);
    expect(() => saveManifest(manifest, alias, repo)).toThrow(/source repository/);
  });

  it('rejects unsafe manifest ids before writing', () => {
    const state = temp('l2z-state-');
    const manifest = analyzeProject(fixture);
    expect(() =>
      saveManifest({ ...manifest, manifestId: '../escape' }, state, fixture)
    ).toThrow(/Unsafe manifestId/);
    expect(existsSync(path.join(state, 'manifests'))).toBe(false);
  });
});

describe('M3 secret redaction and target confinement', () => {
  it('rejects source/target overlap, including symlink aliases, before generation', () => {
    const source = temp('l2z-source-');
    const target = path.join(source, 'target');
    mkdirSync(target);
    const alias = path.join(temp('l2z-alias-'), 'source');
    symlinkSync(source, alias);
    const manifest = analyzeProject(fixture);
    manifest.source.root = source;
    for (const candidate of [source, target, alias, path.dirname(source)]) {
      expect(() => preflightTarget(candidate, source)).toThrow(/must not overlap/);
    }
    expect(() => generateModel(manifest, 'model:app/User.php:User', alias, true)).toThrow(/must not overlap/);
    expect(existsSync(path.join(source, 'app'))).toBe(false);
  });

  it('masks secret JSON values but preserves route information', () => {
    const output = redactSecrets(
      JSON.stringify([
        { method: 'GET', uri: '/users', password: 'hunter2', headers: { Authorization: 'Bearer abc' } },
      ])
    );
    const parsed = JSON.parse(output) as Array<Record<string, unknown>>;
    expect(parsed[0]?.uri).toBe('/users');
    expect(parsed[0]?.password).toBe('[redacted]');
    expect((parsed[0]?.headers as Record<string, unknown>)?.Authorization).toBe('[redacted]');
  });

  it('redacts secret-looking plain text lines', () => {
    expect(redactSecrets('API_TOKEN=abc\nGET /users')).toBe('[redacted]\nGET /users');
  });

  it('never writes generated code outside the target app', () => {
    const root = temp('l2z-target-');
    writeFileSync(path.join(root, 'package.json'), JSON.stringify({ dependencies: { '@zintrust/core': '*' } }));
    mkdirSync(path.join(root, 'config'));
    mkdirSync(path.join(root, 'routes'));
    writeFileSync(path.join(root, 'routes', 'api.ts'), 'export function registerRoutes(): void {}\n');
    expect(() => safeTargetPath(root, '../escape.ts')).toThrow(/escapes/);

    const manifest = analyzeProject(fixture);
    const poisoned = {
      ...manifest,
      items: manifest.items.map((item) =>
        item.id === 'model:app/User.php:User' ? { ...item, target: { ...item.target, path: '../escape.ts' } } : item
      ),
    };
    expect(() => generateModel(poisoned, 'model:app/User.php:User', root, false)).toThrow(/escapes/);
  });

  it('rejects generated writes that escape through a symlinked directory', () => {
    const root = temp('l2z-target-');
    const outside = temp('l2z-outside-');
    writeFileSync(path.join(root, 'package.json'), JSON.stringify({ dependencies: { '@zintrust/core': '*' } }));
    mkdirSync(path.join(root, 'config'));
    mkdirSync(path.join(root, 'routes'));
    mkdirSync(path.join(root, 'app'));
    writeFileSync(path.join(root, 'routes', 'api.ts'), 'export function registerRoutes(): void {}\n');
    symlinkSync(outside, path.join(root, 'app', 'Models'));

    expect(() => safeTargetPath(root, 'app/Models/User.ts')).toThrow(/escapes/);
    expect(() => writeGenerated(root, 'app/Models/User.ts', 'export {}\n', false)).toThrow(/escapes/);
    expect(existsSync(path.join(outside, 'User.ts'))).toBe(false);
  });
});
