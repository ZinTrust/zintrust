import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { analyzeProject, listManifests, loadManifest, saveManifest } from '../src/index.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const fixture = path.join(here, 'fixtures', 'laravel-6');

describe('M1 manifest checkpoints', () => {
  it('saves, lists and reloads a manifest from a state directory outside the repo', () => {
    const stateDir = mkdtempSync(path.join(tmpdir(), 'l2z-state-'));
    try {
      const manifest = analyzeProject(fixture);
      const saved = saveManifest(manifest, stateDir, fixture);
      expect(saved.startsWith(path.resolve(stateDir))).toBe(true);
      expect(listManifests(stateDir).map((item) => item.manifestId)).toContain(manifest.manifestId);
      const loaded = loadManifest(manifest.manifestId, stateDir);
      expect(loaded?.manifestId).toBe(manifest.manifestId);
      expect(loaded?.summary.model).toBe(2);
    } finally {
      rmSync(stateDir, { recursive: true, force: true });
    }
  });

  it('refuses to write checkpoints inside the Laravel source repo', () => {
    expect(() => saveManifest(analyzeProject(fixture), fixture, fixture)).toThrow(/must not be inside/);
  });

  it('treats a child directory named ..state as inside the source repo', () => {
    const repo = mkdtempSync(path.join(tmpdir(), 'l2z-dotdot-'));
    const stateDir = path.join(repo, '..state');
    mkdirSync(stateDir);
    try {
      expect(() => saveManifest(analyzeProject(fixture), stateDir, repo)).toThrow(/must not be inside/);
      expect(existsSync(path.join(stateDir, 'manifests'))).toBe(false);
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  });

  it('refuses a manifests symlink that points into the source repo', () => {
    const repo = mkdtempSync(path.join(tmpdir(), 'l2z-repo-'));
    const stateDir = mkdtempSync(path.join(tmpdir(), 'l2z-state-'));
    const leaked = path.join(repo, 'leaked');
    mkdirSync(leaked);
    symlinkSync(leaked, path.join(stateDir, 'manifests'));
    try {
      expect(() => saveManifest(analyzeProject(fixture), stateDir, repo)).toThrow(/must not be inside/);
      expect(readdirSync(leaked)).toEqual([]);
    } finally {
      rmSync(repo, { recursive: true, force: true });
      rmSync(stateDir, { recursive: true, force: true });
    }
  });

  it('does not follow a pre-existing temporary-file symlink', () => {
    const repo = mkdtempSync(path.join(tmpdir(), 'l2z-repo-'));
    const stateDir = mkdtempSync(path.join(tmpdir(), 'l2z-state-'));
    const manifest = analyzeProject(fixture);
    const directory = path.join(stateDir, 'manifests');
    mkdirSync(directory);
    const leak = path.join(repo, 'leak.json');
    const temporary = path.join(directory, `${manifest.manifestId}.json.${process.pid}.tmp`);
    symlinkSync(leak, temporary);
    try {
      const saved = saveManifest(manifest, stateDir, repo);
      expect(saved.endsWith(`${manifest.manifestId}.json`)).toBe(true);
      expect(existsSync(leak)).toBe(false);
      expect(existsSync(saved)).toBe(true);
    } finally {
      rmSync(repo, { recursive: true, force: true });
      rmSync(stateDir, { recursive: true, force: true });
    }
  });

  it('rejects traversal in manifest ids', () => {
    expect(loadManifest('../etc/passwd', tmpdir())).toBeUndefined();
  });

  it('returns an empty list for a directory with no checkpoints', () => {
    const stateDir = mkdtempSync(path.join(tmpdir(), 'l2z-empty-'));
    try {
      expect(listManifests(stateDir)).toEqual([]);
    } finally {
      rmSync(stateDir, { recursive: true, force: true });
    }
  });
});
