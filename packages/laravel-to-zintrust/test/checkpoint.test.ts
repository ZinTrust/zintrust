import { mkdtempSync, rmSync } from 'node:fs';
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
