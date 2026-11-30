import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { detectLaravelVersion } from '../src/index.js';

const created: string[] = [];

const tempRepo = (): string => {
  const directory = mkdtempSync(path.join(tmpdir(), 'l2z-version-'));
  created.push(directory);
  return directory;
};

const writeJson = (root: string, file: string, value: unknown): void => {
  writeFileSync(path.join(root, file), JSON.stringify(value), 'utf8');
};

afterEach(() => {
  while (created.length > 0) {
    const directory = created.pop();
    if (directory !== undefined) rmSync(directory, { recursive: true, force: true });
  }
});

describe('M1 version detection', () => {
  it('prefers the locked framework version over a broad constraint', () => {
    const root = tempRepo();
    writeJson(root, 'composer.json', {
      require: { 'laravel/framework': '^6.0.4|^7.0|^8.0|^9.0', php: '^7.3|^8.0' },
    });
    writeJson(root, 'composer.lock', {
      packages: [{ name: 'laravel/framework', version: 'v9.17.0' }],
    });
    const info = detectLaravelVersion(root);
    expect(info.major).toBe(9);
    expect(info.version).toBe('9.17.0');
    expect(info.profile).toBe('classic-8/9');
    expect(info.phpMin).toBe('8.0');
    expect(info.evidence.some((line) => line.includes('composer.lock'))).toBe(true);
  });

  it('infers Laravel 6 from the legacy app/User.php layout', () => {
    const root = tempRepo();
    mkdirSync(path.join(root, 'app'));
    writeFileSync(path.join(root, 'app/User.php'), '<?php class User {}');
    const info = detectLaravelVersion(root);
    expect(info.major).toBe(6);
    expect(info.profile).toBe('classic-6/7');
    expect(info.skeleton).toBe('classic');
    expect(info.evidence).toContain('app/User.php exists');
  });

  it('infers a slim profile for an app/Models + bootstrap/app.php layout', () => {
    const root = tempRepo();
    mkdirSync(path.join(root, 'app/Models'), { recursive: true });
    mkdirSync(path.join(root, 'bootstrap'));
    writeFileSync(path.join(root, 'bootstrap/app.php'), '<?php return new Illuminate\\Foundation\\Application();');
    const info = detectLaravelVersion(root);
    expect(info.major).toBe(11);
    expect(info.profile).toBe('slim-11/12');
    expect(info.skeleton).toBe('slim');
  });

  it('accepts major-only php constraints and never throws on invalid composer.json', () => {
    const root = tempRepo();
    writeFileSync(path.join(root, 'composer.json'), '{ invalid json');
    expect(detectLaravelVersion(root).major).toBe(0);
    writeJson(root, 'composer.json', {
      require: { 'laravel/framework': 'dev-master', php: '^8' },
    });
    const info = detectLaravelVersion(root);
    expect(info.major).toBe(0);
    expect(info.phpMin).toBe('8.0');
    expect(info.parserVersion).toBe(800);
  });
});
